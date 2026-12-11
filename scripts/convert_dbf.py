#!/usr/bin/env python3
# Rebuilt with care by Baden Erb (badenerb.com)
"""Convert a CemSearch dBASE table (.DBF + .DBT memo) to JSON for the site.

Usage:
    python scripts/convert_dbf.py data/raw/CANTON.DBF frontend/data

A table holds one cemetery (CANTON.DBF) or many (RNFRWREC.DBF has 154); each
row's FILE_NO is its cemetery's code. One file per cemetery is written,
frontend/data/<code>.json, and any cemetery not yet in
frontend/data/cemeteries.json is added to it, named by its code until its
real name and details are filled in. Entries already there are left alone.

The original .DBF/.DBT/.MDX files are private and git-ignored. This script
writes the public copy. Everyone is published, including people with no
death date (permission given, December 2026); the site keeps their pages out
of search engines, as it does for recent deaths. The table's "_INFO_"
metadata row is left out, and contributors' email addresses, street
addresses, postal codes and phone numbers are removed from the memo notes.

Requires: pip install dbfread
"""
import json
import re
import sys
from pathlib import Path

from dbfread import DBF


def clean(value):
    """Trim whitespace and collapse CR/LF and runs of spaces in text fields."""
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


# Tolerates stray spaces typed around "@" or dots, e.g. "name@ rogers.com".
EMAIL = re.compile(r"[\w.+-]+\s*@\s*[\w-]+(?:\s*\.\s*[\w-]+)+")
PHONE = re.compile(r"\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b")
POSTAL = re.compile(r"\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b")  # Canadian postal code
STREET = re.compile(r",?\s*\b\d+\s+(?:[A-Z][\w']*\s+){1,3}"
                    r"(?:Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Crescent|Cres|Court|Ct|Boulevard|Blvd)\b\.?"
                    r"(?:,?\s*[A-Z][a-z]+(?:\s+(?:ON|Ont|Ontario))?)?")


def redact(memo):
    """Remove contributors' contact details from a memo before it is published."""
    original = memo
    memo = re.sub(r"\b(Info(?:rmation)? from)\s+" + EMAIL.pattern, r"\1 a contributor", memo, flags=re.I)
    memo = EMAIL.sub("[email removed]", memo)
    memo = STREET.sub("", memo)
    memo = POSTAL.sub("", memo)
    memo = PHONE.sub("", memo)
    if memo == original:
        return memo  # nothing removed: publish the note exactly as written
    # Tidy punctuation left behind by the removals.
    memo = re.sub(r"\s+([,.])", r"\1", memo)
    memo = re.sub(r"([,.])(?:\s*[,.])+", r"\1", memo)
    return re.sub(r"\s{2,}", " ", memo).strip()


def url_safe(stone):
    """A stone number as it appears in a page address. Letters, digits and @
    (113A, RS1, @1019) are kept; any other character becomes _ and its hex
    code (12.5 -> 12_2E5, `82 -> _6082), so different stone numbers never
    share an address. build_site.py's old-link page does the same."""
    return re.sub(r"[^A-Za-z0-9@]", lambda m: "_%02X" % ord(m.group()), stone) or "_"


def clean_date(value):
    """Return YYYYMMDD with '?' for unknown digits (e.g. '1833????').

    Some dates are stored short, like '200406' for June 2004; pad those.
    """
    value = clean(value)
    if not re.fullmatch(r"[0-9]{2}[0-9?]{2,6}", value):
        return ""
    return value.ljust(8, "?")


def to_int(value):
    value = clean(value)
    return int(value) if value.isdigit() else None


def soundex(name):
    """Standard American Soundex, matching the SSDX/GSDX columns in the table."""
    codes = {**dict.fromkeys("BFPV", "1"), **dict.fromkeys("CGJKQSXZ", "2"),
             **dict.fromkeys("DT", "3"), "L": "4", **dict.fromkeys("MN", "5"), "R": "6"}
    letters = [c for c in name.upper() if c.isalpha()]
    if not letters:
        return ""
    out, prev = letters[0], codes.get(letters[0], "")
    for c in letters[1:]:
        code = codes.get(c, "")
        if code and code != prev:
            out += code
        if c not in "HW":  # H and W don't separate letters with the same code
            prev = code
    return (out + "000")[:4]


def convert(dbf_path):
    """Return {code: {"name", "records", "undated"}} for every cemetery in the table."""
    table = DBF(dbf_path, encoding="cp1252", char_decode_errors="replace")
    cemeteries = {}

    # A record's id matches the old cemsearch.ca person ID: the stone number
    # and the person's position on that stone in its cemetery, counting from 0
    # in file order (CANTON163^1 is the second person on stone 163). Everyone
    # counts, so the numbers match the old site and old links can be
    # forwarded. Stored as "163-1"; the page is
    # CANTON-163-1.
    on_stone = {}
    for row in table:
        code = clean(row["FILE_NO"]).upper() or Path(dbf_path).stem.upper()
        cem = cemeteries.setdefault(code, {"name": "", "records": [], "undated": 0})
        if clean(row["STONE_NO"]) == "_INFO_":
            cem["name"] = clean(row["GIVEN"])
            continue
        stone_no = clean(row["STONE_NO"])
        position = on_stone.get((code, stone_no), 0)
        on_stone[(code, stone_no)] = position + 1
        died = clean_date(row["DIED"])
        if not died:
            cem["undated"] += 1

        surname, given = clean(row["SURNAME"]), clean(row["GIVEN"])
        rec = {
            "id": f"{url_safe(stone_no)}-{position}",
            "surname": surname,
            "given": given,
            "maiden": clean(row["MAIDEN"]),
            "sex": clean(row["SEX"]),
            "born": clean_date(row["BORN"]),
            "died": died,
            "age": [to_int(row["AGEYEARS"]), to_int(row["AGEMOS"]), to_int(row["AGEDAYS"])],
            "buried": clean(row["BURIED"]),
            "section": clean(row["SECT_NO"]),
            "row": clean(row["ROW_NO"]),
            "plot": clean(row["PLOT_NO"]),
            "stone": clean(row["STONE_NO"]),
            # The old system's own Soundex codes. They sometimes differ from
            # standard Soundex (e.g. Knight -> C523), so the site checks both.
            "sdx": clean(row["SSDX"]).replace("?", ""),
            "msdx": clean(row["MSDX"]).replace("?", ""),
            "memo": redact(clean(row["MEMO"])),
        }
        # Drop empty values to keep the file small; the site treats missing as blank.
        cem["records"].append({k: v for k, v in rec.items() if v not in ("", None) and v != [None, None, None]})

    return cemeteries


def main():
    if len(sys.argv) != 3 or not Path(sys.argv[2]).is_dir():
        sys.exit(__doc__)
    src, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    cemeteries = convert(src)

    # Check every cemetery before writing any: no two records may share a page.
    for code, cem in cemeteries.items():
        ids = [r["id"] for r in cem["records"]]
        if len(ids) != len(set(ids)):
            dupes = sorted({i for i in ids if ids.count(i) > 1})
            sys.exit(f"{src.name}: two {code} records would share a page address: {', '.join(dupes[:10])}")

    manifest_path = out_dir / "cemeteries.json"
    manifest = (json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists()
                else {"cemeteries": []})
    known = {c["code"]: c for c in manifest["cemeteries"]}
    # The date the table was last updated, from its header: shown on the site
    # as when each cemetery's data was last updated.
    data_date = DBF(src, load=False, ignore_missing_memofile=True).date
    added = []
    for code in sorted(cemeteries):
        cem = cemeteries[code]
        file = known[code]["file"] if code in known else f"{code.lower()}.json"
        payload = {"cemetery": cem["name"] or code, "code": code,
                   "count": len(cem["records"]), "records": cem["records"]}
        (out_dir / file).write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                                    encoding="utf-8")
        if code not in known:
            # Named by its code until the real name and details are filled in.
            entry = {"code": code, "name": cem["name"] or code, "file": file}
            manifest["cemeteries"].append(entry)
            known[code] = entry
            added.append(code)
        if data_date:
            known[code]["data_date"] = data_date.isoformat()
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    records = [r for cem in cemeteries.values() for r in cem["records"]]
    undated = sum(cem["undated"] for cem in cemeteries.values())
    # Report how often the stored codes differ from standard Soundex.
    mismatches = [r for r in records if r.get("surname") and r.get("sdx") != soundex(r["surname"])]
    print(f"{src.name}: wrote {len(records):,} records for {len(cemeteries)} cemeter"
          f"{'y' if len(cemeteries) == 1 else 'ies'} to {out_dir}/")
    if added:
        print(f"  added {len(added)} cemeter{'y' if len(added) == 1 else 'ies'} to {manifest_path}, "
              f"named by code until their details are filled in")
    print(f"  {undated:,} record(s) have no death date: published, kept out of search engines")
    print(f"  stored surname Soundex differs from standard for {len(mismatches):,} record(s)")


if __name__ == "__main__":
    main()
