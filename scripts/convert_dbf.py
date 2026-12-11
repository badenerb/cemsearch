#!/usr/bin/env python3
"""Convert a CemSearch dBASE cemetery table (.DBF + .DBT memo) to JSON for the site.

Usage:
    python scripts/convert_dbf.py data/raw/CANTON.DBF frontend/data/canton.json

The original .DBF/.DBT/.MDX files are private and git-ignored. This script
writes the public copy, and leaves out:
  * the table's "_INFO_" metadata row
  * anyone with no death date who is not marked as buried here, since they
    may still be living (pre-arranged stones). People marked buried here
    with no recorded date are historic graves and are kept, as the old
    site shows them.
and it removes contributors' email addresses, street addresses, postal codes
and phone numbers from the memo notes.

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
    """A stone number as it appears in a page address: letters, digits and @
    (e.g. 113A, RS1, @1019) are kept; anything else becomes _."""
    return re.sub(r"[^A-Za-z0-9@]", "_", stone) or "_"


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
    table = DBF(dbf_path, encoding="cp1252", char_decode_errors="replace")
    records, skipped_living, meta = [], 0, {}

    # A record's id matches the old cemsearch.ca person ID: the stone number
    # and the person's position on that stone, counting from 0 in file order
    # (CANTON163^1 is the second person on stone 163). Everyone counts,
    # including people left out below, so the numbers match the old site and
    # old links can be forwarded. Stored as "163-1"; the page is CANTON-163-1.
    on_stone = {}
    for row in table:
        if clean(row["STONE_NO"]) == "_INFO_":
            meta = {"name": clean(row["GIVEN"]), "code": clean(row["FILE_NO"])}
            continue
        stone_no = clean(row["STONE_NO"])
        position = on_stone.get(stone_no, 0)
        on_stone[stone_no] = position + 1
        died = clean_date(row["DIED"])
        if not died and clean(row["BURIED"]) != "Y":
            skipped_living += 1
            continue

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
        records.append({k: v for k, v in rec.items() if v not in ("", None) and v != [None, None, None]})

    return meta, records, skipped_living


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, dest = Path(sys.argv[1]), Path(sys.argv[2])
    meta, records, skipped = convert(src)

    # Report how often the stored codes differ from standard Soundex.
    mismatches = [r for r in records if r.get("surname") and r.get("sdx") != soundex(r["surname"])]

    ids = [r["id"] for r in records]
    if len(ids) != len(set(ids)):
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        sys.exit(f"{src.name}: two records would share a page address: {', '.join(dupes)}")

    dest.parent.mkdir(parents=True, exist_ok=True)
    payload = {"cemetery": meta.get("name") or src.stem.title(), "code": meta.get("code", src.stem),
               "count": len(records), "records": records}
    dest.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"{src.name}: wrote {len(records)} records to {dest}")
    print(f"  left out {skipped} record(s) with no death date and not buried here (possibly living)")
    print(f"  stored surname Soundex differs from standard for {len(mismatches)} record(s)")


if __name__ == "__main__":
    main()
