#!/usr/bin/env python3
# Rebuilt with care by Baden Erb (badenerb.com)
"""Build the published site: copy frontend/ to _site/ and add everything
search engines and AI tools need to find and understand it.

Usage:
    python3 scripts/build_site.py            # then: python3 -m http.server -d _site

What it generates (settings come from site.json):
  * records/<CODE>-<id>.html  a static page per burial record, readable
    without JavaScript, with schema.org structured data
  * cemeteries/<CODE>.html  a page per cemetery: location, map, history and
    who compiled it, from the details in frontend/data/cemeteries.json
  * search-engine and social-preview tags on every page (canonical URL,
    robots, Open Graph, Twitter card, JSON-LD)
  * sitemap.xml, robots.txt, llms.txt and 404.html

Crawling policy:
  * While site.json has "indexable": false (the preview), every page is
    marked noindex.
  * Records of deaths in the last "recent_years" years, and records with no
    death date, are always noindex and left out of the sitemap: their notes
    often name living relatives, and some people may still be living.
  * robots.txt welcomes search engines and AI answer/search bots, asks AI
    training crawlers to stay out, and keeps all crawlers away from search
    results, which are endless combinations of URLs.

Standard library only, so it runs on any Python 3.9+ (including GitHub Actions).
"""
import datetime
import hashlib
import html
import json
import re
import shutil
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend"
OUT = ROOT / "_site"

CFG = json.loads((ROOT / "site.json").read_text(encoding="utf-8"))
BASE = CFG["base_url"].rstrip("/")                 # e.g. https://www.cemsearch.ca
BASE_PATH = urlparse(BASE).path.rstrip("/")         # "" or "/cemsearch"
INDEXABLE = bool(CFG.get("indexable"))
TODAY = datetime.date.today()
RECENT_CUTOFF = TODAY.year - int(CFG.get("recent_years", 25))
SOCIAL_IMAGE = f"{BASE}/images/social-card.png"

# Pages always kept out of search results: search results and the old
# record.html?id= address, which now just forwards to records/<id>.html.
ALWAYS_NOINDEX = {"search.html", "record.html", "404.html"}
SITEMAP_PAGES = ["index.html", "cemeteries.html", "tutorial.html", "about.html", "contact.html"]

# AI crawlers that collect pages to train models. Answer/search bots
# (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User,
# PerplexityBot, Perplexity-User) and search engines are allowed.
AI_TRAINING_BOTS = [
    "GPTBot", "ClaudeBot", "anthropic-ai", "Google-Extended", "Applebot-Extended",
    "CCBot", "meta-externalagent", "Bytespider",
]

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August",
               "September", "October", "November", "December"]

esc = html.escape


# ---------------------------------------------------------------------------
# Record formatting: mirrors frontend/js/records.js so both look the same.
# ---------------------------------------------------------------------------

def format_date(d):
    if not d:
        return ""
    y, m, day = d[:4], d[4:6], d[6:8]
    month = MONTHS[int(m) - 1] if m.isdigit() and 1 <= int(m) <= 12 else ""
    dd = str(int(day)) if month and day.isdigit() and int(day) > 0 else ""
    return " ".join(p for p in (dd, month, y) if p)


def iso_date(d):
    """schema.org date: YYYY-MM-DD, YYYY-MM or YYYY; None if the year is unknown."""
    if not d or not d[:4].isdigit():
        return None
    y, m, day = d[:4], d[4:6], d[6:8]
    if not (m.isdigit() and 1 <= int(m) <= 12):
        return y
    if not (day.isdigit() and int(day) > 0):
        return f"{y}-{m}"
    return f"{y}-{m}-{day}"


def format_age(age):
    if not age:
        return ""
    y, m, d = (list(age) + [None, None, None])[:3]
    parts = []
    if y is not None:
        parts.append(f"{y} yr{'' if y == 1 else 's'}")
    if m:
        parts.append(f"{m} mo{'' if m == 1 else 's'}")
    if d:
        parts.append(f"{d} day{'' if d == 1 else 's'}")
    return ", ".join(parts)


def full_name(r):
    return " ".join(p for p in (r.get("given"), r.get("surname")) if p) or "Unknown"


def life_span(r):
    born, died = format_date(r.get("born")), format_date(r.get("died"))
    return f"{born or '?'} – {died or '?'}" if born or died else "Dates not recorded"


def short_span(r):
    return " – ".join(p for p in (format_date(r.get("born")), format_date(r.get("died"))) if p)


def plot_parts(r):
    return [p for p in (r.get("section") and f"Sec. {r['section']}",
                        r.get("row") and f"Row {r['row']}",
                        r.get("stone") and f"Stone {r['stone']}") if p]


def stone_key(r):
    """People on the same stone or plot: same cemetery and stone number, as
    the old site's Plot ID (CANTON104;). Section and row are left out: the
    same stone is sometimes recorded as row 2 for one person, 2-3 for another."""
    return (r["code"], r["stone"]) if r.get("stone") else None


def person_fields(r):
    """Details shown on the record page (plot location has its own panel)."""
    sex = {"M": "Male", "F": "Female"}.get(r.get("sex"), "Unknown")
    buried = {"Y": "Yes", "N": "No — named on stone only"}.get(r.get("buried"), "Unknown")
    fields = [("Surname", r.get("surname")), ("Given name(s)", r.get("given")),
              ("Maiden name", r.get("maiden")), ("Sex", sex),
              ("Born", format_date(r.get("born"))), ("Died", format_date(r.get("died")) or "Not recorded"),
              ("Age", format_age(r.get("age"))), ("Buried here", buried)]
    return [(k, v) for k, v in fields if v]


def is_recent(r):
    """Death in the last RECENT_CUTOFF years. Unknown digits count as recent
    if they could be (e.g. '200?'), to err on the side of privacy."""
    y = (r.get("died") or "")[:4]
    if not y or not y[:2].isdigit():
        return True
    return int(y.replace("?", "9")) >= RECENT_CUTOFF


# ---------------------------------------------------------------------------
# Head tags
# ---------------------------------------------------------------------------

def page_url(path):
    return f"{BASE}/" if path in ("", "index.html") else f"{BASE}/{path}"


FB_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="icon"><path fill="currentColor" d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07"/></svg>'


def facebook_share(url):
    """A plain link to Facebook's share page: no Facebook script on our pages,
    so visitors aren't tracked. The post's text and picture come from the
    page's og: tags."""
    return f"https://www.facebook.com/sharer/sharer.php?u={quote(url, safe='')}"


def json_ld(data):
    # "</" would end the <script> element early; escape it.
    return ('  <script type="application/ld+json">\n  '
            + json.dumps(data, ensure_ascii=False, indent=None).replace("</", "<\\/")
            + "\n  </script>\n")


def seo_tags(title, description, path, noindex=False, og_type="website", data=None):
    robots = "noindex, follow" if (noindex or not INDEXABLE) else "index, follow, max-image-preview:large"
    url = page_url(path)
    tags = [
        f'<link rel="canonical" href="{esc(url)}">',
        f'<meta name="robots" content="{robots}">',
        '<meta property="og:site_name" content="CemSearch">',
        '<meta property="og:locale" content="en_CA">',
        f'<meta property="og:type" content="{og_type}">',
        f'<meta property="og:title" content="{esc(title)}">',
        f'<meta property="og:description" content="{esc(description)}">',
        f'<meta property="og:url" content="{esc(url)}">',
        f'<meta property="og:image" content="{esc(SOCIAL_IMAGE)}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        '<meta property="og:image:alt" content="CemSearch: In Search of our Roots">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<meta name="twitter:title" content="{esc(title)}">',
        f'<meta name="twitter:description" content="{esc(description)}">',
        f'<meta name="twitter:image" content="{esc(SOCIAL_IMAGE)}">',
    ]
    block = "  <!-- Search engine and sharing tags: generated by scripts/build_site.py -->\n"
    block += "".join(f"  {t}\n" for t in tags)
    if data:
        block += json_ld(data)
    return block


def site_graph():
    """Organization + WebSite, with a search action, for the homepage."""
    return {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "Organization", "@id": f"{BASE}/#organization",
                "name": "CemSearch", "alternateName": "CemSearch: In Search of our Roots",
                "url": f"{BASE}/", "logo": f"{BASE}/images/logo.png",
                "email": CFG.get("contact_email"),
                "description": "A volunteer-built genealogy database of cemetery and burial records "
                               "in south-central Ontario, Canada.",
                "areaServed": {"@type": "AdministrativeArea", "name": "South-central Ontario, Canada"},
            },
            {
                "@type": "WebSite", "@id": f"{BASE}/#website",
                "name": "CemSearch", "url": f"{BASE}/", "inLanguage": "en-CA",
                "publisher": {"@id": f"{BASE}/#organization"},
                "potentialAction": {
                    "@type": "SearchAction",
                    "target": {"@type": "EntryPoint", "urlTemplate": f"{BASE}/search.html?last={{search_term_string}}"},
                    "query-input": "required name=search_term_string",
                },
            },
        ],
    }


def add_head(page_html, block):
    assert "</head>" in page_html
    return page_html.replace("</head>", block + "</head>", 1)


def meta(page_html, pattern):
    m = re.search(pattern, page_html)
    return html.unescape(m.group(1)) if m else ""


# ---------------------------------------------------------------------------
# Hand-written pages
# ---------------------------------------------------------------------------

REDIRECT = """<!DOCTYPE html>
<html lang="en-CA">
<head>
  <meta charset="UTF-8">
  <meta name="robots" content="noindex">
  <title>Burial Record | CemSearch</title>
  <script>
    // Old address (record.html?id=CODE-stone-n): forward to the record's own page.
    (() => {
      const id = new URLSearchParams(location.search).get('id') || '';
      location.replace(/^[A-Za-z0-9_]+-[A-Za-z0-9@_]+-\\d+$/.test(id) ? `records/${id}.html` : 'search.html');
    })();
  </script>
</head>
<body><p><a href="search.html">Search the records</a></p></body>
</html>
"""


# ---------------------------------------------------------------------------
# Search index: records grouped by surname sound
# ---------------------------------------------------------------------------
# The search page never downloads the whole collection. Records are split
# into small files by Soundex code (data/search/H535.json), and a search
# fetches only the files it needs:
#   * "Sounds like" Henwood -> the one file H535.json
#   * Contains / Starts with / Exact -> data/search/surnames.json (every
#     distinct surname and maiden name) says which names match; the files
#     for those names' Soundex codes are fetched.
# A record is filed under the code of every word of its surname and maiden
# name, and under the old system's stored codes, so it is found by exactly
# the searches that found it before. norm() and soundex() match records.js.

SDX_CODES = {**dict.fromkeys("bfpv", "1"), **dict.fromkeys("cgjkqsxz", "2"),
             **dict.fromkeys("dt", "3"), "l": "4", **dict.fromkeys("mn", "5"), "r": "6"}


def norm(s):
    s = unicodedata.normalize("NFD", (s or "").lower())
    return re.sub(r"[\u0300-\u036f]", "", s).strip()


def soundex(name):
    letters = re.sub(r"[^a-z]", "", norm(name))
    if not letters:
        return ""
    out, prev = letters[0].upper(), SDX_CODES.get(letters[0], "")
    for c in letters[1:]:
        code = SDX_CODES.get(c, "")
        if code and code != prev:
            out += code
        if c not in "hw":
            prev = code
    return (out + "000")[:4]


def search_keys(r):
    """Every Soundex file a record belongs in."""
    keys = {r.get("sdx"), r.get("msdx")}
    for name in (r.get("surname"), r.get("maiden")):
        keys.update(soundex(w) for w in re.split(r"[\s-]+", norm(name)))
    return {k for k in keys if k} or {"_"}


def build_search_index(cemeteries, records):
    out_dir = OUT / "data" / "search"
    out_dir.mkdir(parents=True, exist_ok=True)
    groups, names = {}, {}
    for r in records:
        rec = {k: v for k, v in r.items() if k not in ("cemetery", "location", "uid")}
        for key in search_keys(r):
            groups.setdefault(key, []).append(rec)
        for n in {r.get("surname"), r.get("maiden")} - {None, ""}:
            names[n] = names.get(n, 0) + 1   # records with this surname or maiden name

    sha = hashlib.sha256()
    for key in sorted(groups):
        text = json.dumps({"records": groups[key]}, ensure_ascii=False, separators=(",", ":"))
        (out_dir / f"{key}.json").write_text(text, encoding="utf-8")
        sha.update(key.encode() + text.encode("utf-8"))
    # Names and, in the same order, how many records each has: enough to say
    # how many records a too-broad "contains" search would have found.
    ordered = sorted(names, key=str.lower)
    text = json.dumps({"names": ordered, "counts": [names[n] for n in ordered]},
                      ensure_ascii=False, separators=(",", ":"))
    (out_dir / "surnames.json").write_text(text, encoding="utf-8")
    sha.update(text.encode("utf-8"))

    # The manifest tells the browser how many records each cemetery has (so
    # no page downloads a cemetery just to count it) and the search files'
    # version, for cache busting.
    manifest_path = OUT / "data" / "cemeteries.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    counts = {}
    for r in records:
        counts[r["code"]] = counts.get(r["code"], 0) + 1
    titles = [cemetery_title(c) for c in manifest["cemeteries"]]
    for c in manifest["cemeteries"]:
        c["count"] = counts.get(c["code"], 0)
        # Display forms, so the scripts don't each rebuild them. "label" is for
        # lists and dropdowns: a name used twice gets its township added.
        c["title"], c["place"] = cemetery_title(c), cemetery_place(c)
        c["label"] = (f'{c["title"]} ({c["place"].split(",")[0]})' if titles.count(c["title"]) > 1
                      else c["title"])
    # The newest export date of any cemetery, for "last updated" on the site.
    manifest["dataUpdated"] = max((c["data_date"] for c in manifest["cemeteries"] if c.get("data_date")), default=None)
    manifest["searchVersion"] = sha.hexdigest()[:10]
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    sizes = sorted(f.stat().st_size for f in out_dir.glob("*.json") if f.name != "surnames.json")
    return len(groups), (out_dir / "surnames.json").stat().st_size, sizes


# Old cemsearch.ca record links (burial/?pid=CANTON163^1) forward to the new
# record pages (records/CANTON-163-1.html). The old ID runs the cemetery code
# straight into the stone number, so it is split on the longest known code.
OLD_LINK = """<!DOCTYPE html>
<html lang="en-CA">
<head>
  <meta charset="UTF-8">
  <meta name="robots" content="noindex">
  <title>Burial Record | CemSearch</title>
  <script>
    (() => {
      const codes = __CODES__;
      const pid = (new URLSearchParams(location.search).get('pid') || '').trim().replace(/;$/, '');
      const m = pid.match(/^(.+)\\^(\\d+)$/);
      const code = m && codes.filter(c => m[1].toUpperCase().startsWith(c)).sort((a, b) => b.length - a.length)[0];
      const stone = code && m[1].slice(code.length).replace(/[^A-Za-z0-9@]/g, ch => '_' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));  // as convert_dbf.py's url_safe
      location.replace(stone ? `../records/${code}-${stone}-${m[2]}.html` : '../search.html');
    })();
  </script>
</head>
<body><p><a href="../search.html">Search the records</a></p></body>
</html>
"""


def build_static_pages():
    for src in sorted(SRC.glob("*.html")):
        name = src.name
        text = src.read_text(encoding="utf-8")
        title = meta(text, r"<title>(.*?)</title>")
        desc = meta(text, r'<meta name="description" content="([^"]*)"')
        data = site_graph() if name == "index.html" else None
        text = add_head(text, seo_tags(title, desc, name, noindex=name in ALWAYS_NOINDEX, data=data))
        (OUT / name).write_text(text, encoding="utf-8")
    # record.html is the template for record pages; on the published site its
    # old ?id= address forwards to the pre-built page.
    (OUT / "record.html").write_text(REDIRECT, encoding="utf-8")


# ---------------------------------------------------------------------------
# Record pages
# ---------------------------------------------------------------------------

REL_URL = re.compile(r'((?:href|src)=")(?!https?:|#|mailto:|data:|/)([^"]*)"')


def prefix_urls(fragment, prefix):
    """Point relative links in a shared header/footer at the right place."""
    return REL_URL.sub(lambda m: f'{m.group(1)}{prefix}{m.group(2)}"', fragment)


def load_records():
    cemeteries = json.loads((SRC / "data" / "cemeteries.json").read_text(encoding="utf-8"))["cemeteries"]
    records = []
    for c in cemeteries:
        data = json.loads((SRC / "data" / c["file"]).read_text(encoding="utf-8"))
        for r in data["records"]:
            records.append({**r, "code": c["code"], "cemetery": cemetery_title(c),
                            "place": cemetery_place(c), "region": c.get("province") or "ON",
                            "country_code": "US" if c.get("country") == "USA" else "CA",
                            "uid": f"{c['code']}-{r['id']}"})
    return cemeteries, records


def record_description(r, recent):
    place = f"{r['cemetery']}, {r['place']}"
    text = f"Burial record for {full_name(r)} ({life_span(r)}), {place}."
    if r.get("memo") and not recent:
        text += f" {r['memo']}"
    return text if len(text) <= 160 else text[:157].rsplit(" ", 1)[0] + "…"


def record_data(r, url, title, recent):
    person = {"@type": "Person", "@id": f"{url}#person", "name": full_name(r)}
    if r.get("given"):
        person["givenName"] = r["given"]
    if r.get("surname") and r["surname"] != "?":
        person["familyName"] = r["surname"]
    if r.get("maiden"):
        person["additionalName"] = f"née {r['maiden']}"
    if iso_date(r.get("born")):
        person["birthDate"] = iso_date(r["born"])
    if iso_date(r.get("died")):
        person["deathDate"] = iso_date(r["died"])
    if r.get("sex") in ("M", "F"):
        person["gender"] = "https://schema.org/" + ("Male" if r["sex"] == "M" else "Female")
    if r.get("memo") and not recent:
        person["description"] = r["memo"]

    locality = r["place"].split(",")[0].strip()
    cemetery = {"@type": "Cemetery", "@id": f"{BASE}/cemeteries/{r['code']}.html#cemetery",
                "name": r["cemetery"], "url": f"{BASE}/cemeteries/{r['code']}.html",
                "address": {"@type": "PostalAddress", "addressLocality": locality,
                            "addressRegion": r["region"], "addressCountry": r["country_code"]}}
    return {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebPage", "@id": url, "url": url, "name": title, "inLanguage": "en-CA",
             "isPartOf": {"@type": "WebSite", "@id": f"{BASE}/#website", "name": "CemSearch", "url": f"{BASE}/"},
             "about": {"@id": f"{url}#person"}, "mentions": cemetery,
             "breadcrumb": {"@type": "BreadcrumbList", "itemListElement": [
                 {"@type": "ListItem", "position": 1, "name": "Home", "item": f"{BASE}/"},
                 {"@type": "ListItem", "position": 2, "name": "Search Records", "item": f"{BASE}/search.html"},
                 {"@type": "ListItem", "position": 3, "name": full_name(r), "item": url}]}},
            person,
        ],
    }


def record_main(r, others):
    name = esc(full_name(r))
    fields = "".join(f"<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>" for k, v in person_fields(r))
    plot = "".join(f"<div><dt>{esc(v)}</dt><dd>{k}</dd></div>"
                   for k, v in (("Section", r.get("section")), ("Row", r.get("row")),
                                ("Plot", r.get("plot")), ("Stone", r.get("stone"))) if v)
    memo = (f'<section class="record-panel"><h2>Notes</h2><p class="record-note">{esc(r["memo"])}</p></section>'
            if r.get("memo") else "")
    stone = ""
    if others:
        items = "".join(f'<li><a href="{esc(o["uid"])}.html">{esc(full_name(o))}</a>'
                        f'<span class="muted">{esc(short_span(o))}</span></li>' for o in others)
        stone = f'<section class="record-panel"><h2>On the same stone or plot</h2><ul class="stone-list">{items}</ul></section>'
    place = r["place"]
    url = page_url(f"records/{r['uid']}.html")
    plot_text = ", ".join(plot_parts(r))
    cite = (f"CemSearch, {r['cemetery']} ({place}), burial record for {full_name(r)} "
            f"({life_span(r)}){', ' + plot_text if plot_text else ''}. {url}.")
    accessed = f"{MONTHS_LONG[TODAY.month - 1]} {TODAY.day}, {TODAY.year}"
    maiden = f'<p class="record-banner-sub">Née {esc(r["maiden"])}</p>' if r.get("maiden") else ""
    code = esc(r["code"])

    return f'''  <main id="main">
    <section class="page-banner record-banner">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="../index.html">Home</a> <span aria-hidden="true">/</span>
          <a href="../search.html" id="crumb-search">Search Records</a> <span aria-hidden="true">/</span>
          <span>{name}</span>
        </nav>
        <p class="eyebrow">{esc(r["cemetery"])}</p>
        <h1>{name}</h1>
        <p class="record-banner-dates">{esc(life_span(r))}</p>
        {maiden}
      </div>
    </section>

    <div class="container">
      <div class="record-actions">
        <a href="../search.html" class="btn btn-text" id="rec-back">← Back to search</a>
        <div class="record-actions-right">
          <button type="button" class="btn btn-outline btn-sm" id="rec-print"><svg viewBox="0 0 24 24" aria-hidden="true" class="icon" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>Print</button>
          <a href="../contact.html?record={esc(r['uid'])}#report" class="btn btn-outline btn-sm"><svg viewBox="0 0 24 24" aria-hidden="true" class="icon" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>Suggest a correction</a>
          <a href="{esc(facebook_share(page_url(f"records/{r['uid']}.html")))}" class="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer" aria-label="Share on Facebook (opens in a new tab)">{FB_ICON}Share</a>
        </div>
      </div>

      <div class="record-layout">
        <div class="record-main">
          <section class="record-panel">
            <h2>Details</h2>
            <dl class="record-fields record-fields-page">{fields}</dl>
          </section>
          {stone}
          {memo}
        </div>

        <aside class="record-side">
          <section class="aside-card">
            <p class="eyebrow">Burial Location</p>
            <h2 class="side-title">{esc(r["cemetery"])}</h2>
            <p class="muted">{esc(place)}</p>
            <dl class="glance glance-compact">{plot}</dl>
            <a class="btn btn-primary btn-block" href="../search.html?cemetery={code}">Search this cemetery</a>
            <a class="btn btn-text btn-block" href="../cemeteries/{code}.html">About this cemetery</a>
          </section>

          <section class="aside-card cite-card">
            <p class="eyebrow">Cite this record</p>
            <p class="cite-text" id="rec-cite">{esc(cite)} Accessed <span class="js-accessed">{accessed}</span>.</p>
            <button type="button" class="btn btn-outline btn-sm btn-block" id="rec-cite-copy">Copy citation</button>
          </section>
        </aside>
      </div>
    </div>
  </main>

'''


def page_shell(template_name, prefix):
    """Header and footer of a hand-written page, with links adjusted for a
    page served from a subfolder."""
    template = (SRC / template_name).read_text(encoding="utf-8")
    head = template[:template.index('  <main id="main">')]
    foot = template[template.index("  <!-- ============ Footer ============ -->"):template.index("  <script src=")]
    return prefix_urls(head, prefix), prefix_urls(foot, prefix)


def set_title(page, title, desc):
    # Replacements are functions so text from the records is inserted as is:
    # a note containing a backslash (\u, \1) would otherwise be read as an escape.
    page = re.sub(r"<title>.*?</title>", lambda m: f"<title>{esc(title)}</title>", page, count=1)
    return re.sub(r'<meta name="description" content="[^"]*">',
                  lambda m: f'<meta name="description" content="{esc(desc)}">', page, count=1)


def build_record_pages(records):
    head, foot = page_shell("record.html", "../")
    head = head.replace("<body>", "<body data-static-record>", 1)

    by_stone = {}
    for r in records:
        if stone_key(r):
            by_stone.setdefault(stone_key(r), []).append(r)

    out_dir = OUT / "records"
    out_dir.mkdir(parents=True, exist_ok=True)
    indexed = []
    for r in records:
        recent = is_recent(r)
        path = f"records/{r['uid']}.html"
        title = f"{full_name(r)} ({life_span(r)}) | {r['cemetery']} | CemSearch"
        desc = record_description(r, recent)
        others = [o for o in by_stone.get(stone_key(r), []) if o is not r]

        page = set_title(head, title, desc)
        page = add_head(page, seo_tags(title, desc, path, noindex=recent, og_type="profile",
                                       data=record_data(r, page_url(path), title, recent)))
        page += record_main(r, others) + foot
        page += '  <script src="../js/main.js"></script>\n  <script src="../js/record.js"></script>\n</body>\n</html>\n'
        (out_dir / f"{r['uid']}.html").write_text(page, encoding="utf-8")
        if not recent:
            indexed.append(path)
    return indexed


# ---------------------------------------------------------------------------
# Cemetery pages
# ---------------------------------------------------------------------------

def dms(value, pos, neg):
    """43.99638889 -> N 43° 59′ 47″"""
    hemi = pos if value >= 0 else neg
    total = round(abs(value) * 3600)
    return f"{hemi} {total // 3600}° {total % 3600 // 60}′ {total % 60}″"


def long_date(iso):
    """"2000-12-01" -> "December 1, 2000"; "1985-06" -> "June 1985"; "1978" stays."""
    parts = [int(x) for x in iso.split("-")]
    if len(parts) == 1:
        return str(parts[0])
    if len(parts) == 2:
        return f"{MONTHS_LONG[parts[1] - 1]} {parts[0]}"
    y, m, d = parts
    return f"{MONTHS_LONG[m - 1]} {d}, {y}"


REGIONS = {"ON": "Ontario", "QC": "Quebec", "CT": "Connecticut"}
NOT_CEMETERY = re.compile(r"\b(cemetery|burying ground|burial ground|burials)\b", re.I)


def cemetery_title(c):
    """"Canton Cemetery"; names that already say what they are stay as they are
    ("Old Whitehall Burying Ground")."""
    return c["name"] if NOT_CEMETERY.search(c["name"]) else f"{c['name']} Cemetery"


def cemetery_place(c):
    """"Hope Township, Northumberland County, Ontario"; outside Canada the
    country is added ("Mystic, New London, Connecticut, USA")."""
    parts = [c.get("township"), c.get("county")] if c.get("township") else [c.get("location")]
    region = REGIONS.get(c.get("province") or "ON", c.get("province"))
    country = c.get("country") if c.get("country") not in (None, "Canada") else None
    return ", ".join(p for p in parts + [region, country] if p)


def cemetery_data(c, url, count):
    data = {"@context": "https://schema.org", "@type": "Cemetery", "@id": f"{url}#cemetery",
            "name": cemetery_title(c), "url": url,
            "address": {"@type": "PostalAddress", "addressLocality": cemetery_place(c).split(",")[0].strip(),
                        "addressRegion": c.get("province") or "ON",
                        "addressCountry": "US" if c.get("country") == "USA" else "CA"},
            "containedInPlace": {"@type": "AdministrativeArea",
                                 "name": cemetery_place(c) + ("" if c.get("country") == "USA" else ", Canada")}}
    if c.get("lat") is not None:
        data["geo"] = {"@type": "GeoCoordinates", "latitude": c["lat"], "longitude": c["lon"]}
    if c.get("history"):
        data["description"] = c["history"][0]
    return data


def cemetery_main(c, count):
    name = esc(cemetery_title(c))
    code = esc(c["code"])
    status = "Active" if c.get("active") else ("Inactive" if c.get("active") is False else "")
    lede_bits = [f"{'An active' if c.get('active') else 'A'} cemetery"]
    if c.get("lot"):
        lede_bits.append(f"on {c['lot']}")
    lede = esc(" ".join(lede_bits) + (", " if c.get("lot") else " in ") + f"{cemetery_place(c)}.")

    glance = [(f"{count:,}", "Burial records online"), (status, "Status"),
              (c.get("compiled_by"), "Compiled by"), (c.get("record_keeper"), "Record keeper"),
              (c.get("up_to_date") and long_date(c["up_to_date"]), "Records up to date as of"),
              (c.get("data_date") and long_date(c["data_date"]), "Data last updated")]
    glance_html = "".join(f"<div><dt>{esc(v)}</dt><dd>{esc(k)}</dd></div>" for v, k in glance if v)

    history = ""
    if c.get("history"):
        paras = "".join(f"\n          <p>{esc(t)}</p>" for t in c["history"])
        history = f"""
        <section>
          <h2>History</h2>{paras}
        </section>"""

    location = ""
    if c.get("lat") is not None:
        lat, lon = c["lat"], c["lon"]
        # Keyless Google Maps embed, satellite view, centred on the cemetery.
        embed = f"https://maps.google.com/maps?q={lat:.6f},{lon:.6f}&amp;t=k&amp;z=17&amp;output=embed"
        gmaps = f"https://www.google.com/maps/search/?api=1&amp;query={lat:.6f}%2C{lon:.6f}"
        directions = f"https://www.google.com/maps/dir/?api=1&amp;destination={lat:.6f}%2C{lon:.6f}"
        location = f"""
        <section>
          <h2>Location</h2>
          <p>{esc(c.get("lot") + ", " if c.get("lot") else "")}{esc(cemetery_place(c))}.</p>
          <div class="cem-map">
            <iframe src="{embed}" title="Map of {name}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>
          </div>
          <dl class="cem-coords">
            <div><dt>Latitude</dt><dd>{dms(lat, "N", "S")} <span class="muted">({lat:.6f})</span></dd></div>
            <div><dt>Longitude</dt><dd>{dms(lon, "E", "W")} <span class="muted">({lon:.6f})</span></dd></div>
          </dl>
          <p class="cem-map-links">
            <a href="{directions}" target="_blank" rel="noopener">Directions in Google Maps</a>
            <a href="{gmaps}" target="_blank" rel="noopener">Open in Google Maps</a>
          </p>
        </section>"""

    return f"""  <main id="main">
    <section class="page-banner">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="../index.html">Home</a> <span aria-hidden="true">/</span>
          <a href="../cemeteries.html">Cemeteries</a> <span aria-hidden="true">/</span>
          <span>{name}</span>
        </nav>
        <p class="eyebrow">{esc(c.get("township") or c.get("location") or cemetery_place(c))}</p>
        <h1>{name}</h1>
        <p class="page-lede">{lede}</p>
      </div>
    </section>

    <div class="container prose-layout">
      <article class="prose">{location}{history}
        <section>
          <h2>About these records</h2>
          <p>
            Our records for {name} come from transcriptions made in the field by
            volunteers, checked against parish registers, cemetery records and
            obituaries. Some stones are broken or worn, so a few inscriptions may be
            incomplete. If you spot a mistake, or know of a burial that is missing, please <a href="../contact.html?type=missing&amp;cemetery={code}#report">let us know</a>.
          </p>
        </section>
      </article>

      <aside class="prose-aside" aria-label="{name} at a glance">
        <div class="aside-card">
          <p class="eyebrow">At a glance</p>
          <dl class="glance">{glance_html}</dl>
          <a href="../search.html?cemetery={code}" class="btn btn-primary btn-block">Search this cemetery</a>
          <a href="../contact.html?type=missing&amp;cemetery={code}#report" class="btn btn-outline btn-block">Report a missing burial</a>
          <a href="{esc(facebook_share(page_url(f"cemeteries/{c['code']}.html")))}" class="btn btn-outline btn-block" target="_blank" rel="noopener noreferrer" aria-label="Share on Facebook (opens in a new tab)">{FB_ICON}Share on Facebook</a>
          <a href="../cemeteries.html" class="btn btn-text btn-block">All cemeteries</a>
        </div>
      </aside>
    </div>
  </main>

"""


def build_cemetery_pages(cemeteries, records):
    head, foot = page_shell("cemeteries.html", "../")
    counts = {}
    for r in records:
        counts[r["code"]] = counts.get(r["code"], 0) + 1
    out_dir = OUT / "cemeteries"
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for c in cemeteries:
        path = f"cemeteries/{c['code']}.html"
        count = counts.get(c["code"], 0)
        title = f"{cemetery_title(c)}, {cemetery_place(c)} | CemSearch"
        desc = (f"{cemetery_title(c)} in {cemetery_place(c)}: location, map, history, and "
                f"{count:,} searchable burial records.")
        page = set_title(head, title, desc)
        page = add_head(page, seo_tags(title, desc, path, data=cemetery_data(c, page_url(path), count)))
        page += cemetery_main(c, count) + foot
        page += '  <script src="../js/main.js"></script>\n</body>\n</html>\n'
        (out_dir / f"{c['code']}.html").write_text(page, encoding="utf-8")
        paths.append(path)
    return paths


# ---------------------------------------------------------------------------
# 404, sitemap, robots.txt, llms.txt
# ---------------------------------------------------------------------------

def build_404():
    """Served for any missing address, at any depth, so links are absolute."""
    template = (SRC / "about.html").read_text(encoding="utf-8")
    head = template[:template.index('  <main id="main">')]
    foot = template[template.index("  <!-- ============ Footer ============ -->"):template.index("  <script src=")]
    head = prefix_urls(head, f"{BASE_PATH}/").replace(' aria-current="page"', "")
    foot = prefix_urls(foot, f"{BASE_PATH}/")
    head = re.sub(r"<title>.*?</title>", "<title>Page not found | CemSearch</title>", head, count=1)
    head = add_head(head, f'  <meta name="robots" content="noindex, follow">\n')
    main = f'''  <main id="main">
    <section class="page-banner">
      <div class="container">
        <h1>Page not found</h1>
        <p class="page-lede">We couldn’t find that page. It may have moved, or the address may be incomplete.</p>
      </div>
    </section>
    <div class="container record-missing">
      <p class="nf-cemetery" id="nf-cemetery" hidden></p>
      <form class="nf-search" action="{BASE_PATH}/search.html" method="get" role="search" aria-label="Search the records">
        <label for="nf-last">Search the records by last name</label>
        <div class="nf-search-row">
          <input id="nf-last" name="last" type="text" autocomplete="off" placeholder="e.g. Henwood" required>
          <button type="submit" class="btn btn-primary">Search</button>
        </div>
      </form>
      <p class="nf-links">
        <a href="{BASE_PATH}/index.html">Home page</a>
        <a href="{BASE_PATH}/cemeteries.html">Cemeteries</a>
        <a href="{BASE_PATH}/contact.html">Contact us</a>
      </p>
    </div>
  </main>
  <script>
    /* A broken record address (records/CODE-…) still names its cemetery:
       point to that cemetery if it is on the site. */
    (() => {{
      const m = location.pathname.match(/[/]records[/]([A-Za-z0-9@]+)-/);
      if (!m) return;
      fetch('{BASE_PATH}/data/cemeteries.json').then(r => r.json()).then(d => {{
        const c = d.cemeteries.find(x => x.code === m[1].toUpperCase());
        if (!c) return;
        const p = document.getElementById('nf-cemetery'), a = document.createElement('a');
        a.href = '{BASE_PATH}/search.html?cemetery=' + encodeURIComponent(c.code);
        a.textContent = 'search ' + c.title;
        p.append('This looks like a record from ' + c.title + '. You can ', a, '.');
        p.hidden = false;
      }}).catch(() => {{}});
    }})();
  </script>

'''
    page = head + main + foot + f'  <script src="{BASE_PATH}/js/main.js"></script>\n</body>\n</html>\n'
    (OUT / "404.html").write_text(page, encoding="utf-8")


def build_sitemaps(record_paths):
    urls = [page_url(p) for p in SITEMAP_PAGES] + [page_url(p) for p in record_paths]
    today = TODAY.isoformat()

    def urlset(chunk):
        body = "".join(f"  <url><loc>{esc(u)}</loc><lastmod>{today}</lastmod></url>\n" for u in chunk)
        return ('<?xml version="1.0" encoding="UTF-8"?>\n'
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + body + "</urlset>\n")

    # A sitemap holds at most 50,000 URLs; past that, write several and an index.
    size = 45000
    chunks = [urls[i:i + size] for i in range(0, len(urls), size)] or [[]]
    if len(chunks) == 1:
        (OUT / "sitemap.xml").write_text(urlset(chunks[0]), encoding="utf-8")
        return len(urls)
    entries = ""
    for n, chunk in enumerate(chunks, 1):
        (OUT / f"sitemap-{n}.xml").write_text(urlset(chunk), encoding="utf-8")
        entries += f"  <sitemap><loc>{BASE}/sitemap-{n}.xml</loc><lastmod>{today}</lastmod></sitemap>\n"
    (OUT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + entries + "</sitemapindex>\n",
        encoding="utf-8")
    return len(urls)


def build_robots():
    p = BASE_PATH
    training = "".join(f"User-agent: {bot}\n" for bot in AI_TRAINING_BOTS)
    text = f"""# CemSearch robots.txt (generated by scripts/build_site.py)
# Search engines and AI answer/search assistants are welcome; please crawl gently.
# Burial records are at {p}/records/ and are all listed in the sitemap, so
# there is no need to crawl search results.
# Note: robots.txt only takes effect at the root of a domain.

# AI training crawlers: please do not collect this site for model training.
{training}Disallow: /

# Everyone else
User-agent: *
Crawl-delay: {int(CFG.get("crawl_delay", 2))}
Disallow: {p}/search.html?
Disallow: {p}/record.html
Allow: {p}/data/cemeteries.json
Disallow: {p}/data/

Sitemap: {BASE}/sitemap.xml
"""
    (OUT / "robots.txt").write_text(text, encoding="utf-8")


def build_llms(cemeteries, total, indexed):
    cem_links = "\n".join(f"  - [{cemetery_title(c)}]({BASE}/cemeteries/{c['code']}.html): location, "
                          f"map, history and who compiled the records" for c in cemeteries)
    names = ", ".join(f"{cemetery_title(c)} ({cemetery_place(c)})" for c in cemeteries)
    text = f"""# CemSearch

> CemSearch ("In Search of our Roots") is a free, volunteer-built genealogy database of cemetery and burial records for south-central Ontario, Canada: north to Haliburton, east to the Quebec border, and west to Bowmanville. The project began in the late 1990s and documents 960 cemeteries in 27 counties.

The collection is being moved to this site one cemetery at a time. Searchable here now: {names}, with {total:,} burial records.

Each burial record has its own page at `{BASE}/records/<CEMETERY>-<id>.html`, for example {BASE}/records/CANTON-104-0.html. Old cemsearch.ca links (`/burial/?pid=CANTON104^0`) forward to these pages. A record page gives the person's name, maiden name, birth and death dates, age, burial location (section, row, plot, stone), notes, and others on the same stone, with schema.org Person data. All indexable records are listed in the sitemap, so there is no need to crawl or query the search page.

Records of recent deaths (the last {CFG.get("recent_years", 25)} years) are not listed for search engines or AI tools, out of respect for living family members. Neither are records with no recorded death date.

When citing a record, please link to its record page. Each page includes a suggested citation.

## Pages

- [Home]({BASE}/): overview and coverage area
- [Search records]({BASE}/search.html): interactive search for people (for human visitors)
- [Cemeteries]({BASE}/cemeteries.html): coverage map and the cemeteries searchable on this site
{cem_links}
- [Tutorial]({BASE}/tutorial.html): how to search and read records
- [About]({BASE}/about.html): sources, accuracy, corrections, and copyright
- [Contact]({BASE}/contact.html): how to reach the team and send corrections

## Records

- [Sitemap]({BASE}/sitemap.xml): every indexable record page ({len(indexed):,} records)

## Usage

- Data is copyright © 2000–{TODAY.year} Longstreet, all rights reserved.
- Please do not use this site to train AI models. Answering questions with a link back to the record page is welcome.
- Please crawl gently and do not send automated queries to the search page.
- Corrections and questions: {CFG.get("contact_email")}
"""
    (OUT / "llms.txt").write_text(text, encoding="utf-8")


# ---------------------------------------------------------------------------
# Cache busting
# ---------------------------------------------------------------------------

ASSET_REF = re.compile(r'((?:href|src)="[^"]*?)((?:css|js)/[\w.-]+\.(?:css|js))"')


def version_assets():
    """Add ?v=<content hash> to data files, stylesheets and scripts, so
    browsers fetch a changed file at once instead of mixing a new page with
    an old cached stylesheet or old records."""
    digest = lambda b: hashlib.sha256(b).hexdigest()[:10]

    # Data first: each cemetery's file gets ?v= in the manifest, then the
    # manifest's own ?v= goes into the scripts that fetch it. The scripts'
    # hashes (below) then change whenever any data changes, so a data update
    # reaches every browser at once instead of after the cache expires.
    manifest_path = OUT / "data" / "cemeteries.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for c in manifest["cemeteries"]:
        f = OUT / "data" / c["file"]
        c["file"] = f'{c["file"]}?v={digest(f.read_bytes())}'
    manifest_text = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    manifest_path.write_text(manifest_text, encoding="utf-8")
    manifest_ref = f"data/cemeteries.json?v={digest(manifest_text.encode('utf-8'))}"
    for js in OUT.glob("js/*.js"):
        text = js.read_text(encoding="utf-8")
        if "'data/cemeteries.json'" in text:
            js.write_text(text.replace("'data/cemeteries.json'", f"'{manifest_ref}'"), encoding="utf-8")

    hashes = {}
    for f in list(OUT.glob("css/*.css")) + list(OUT.glob("js/*.js")):
        hashes[f.relative_to(OUT).as_posix()] = digest(f.read_bytes())

    def tag(m):
        h = hashes.get(m.group(2))
        return f'{m.group(1)}{m.group(2)}?v={h}"' if h else m.group(0)

    for page in OUT.rglob("*.html"):
        text = page.read_text(encoding="utf-8")
        new = ASSET_REF.sub(tag, text)
        if new != text:
            page.write_text(new, encoding="utf-8")


# ---------------------------------------------------------------------------

def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(SRC, OUT)

    build_static_pages()
    cemeteries, records = load_records()
    indexed = build_record_pages(records)
    cem_pages = build_cemetery_pages(cemeteries, records)
    n_groups, names_size, sizes = build_search_index(cemeteries, records)
    (OUT / "burial").mkdir(exist_ok=True)
    (OUT / "burial" / "index.html").write_text(
        OLD_LINK.replace("__CODES__", json.dumps(sorted(c["code"].upper() for c in cemeteries))), encoding="utf-8")
    build_404()
    n_urls = build_sitemaps(cem_pages + indexed)
    build_robots()
    build_llms(cemeteries, len(records), indexed)
    version_assets()

    print(f"Built {OUT.relative_to(ROOT)}/ for {BASE} ({'indexable' if INDEXABLE else 'preview: noindex'})")
    print(f"  {len(records)} record pages; {len(records) - len(indexed)} recent (deaths since "
          f"{RECENT_CUTOFF}, or no death date) kept out of search engines")
    print(f"  {len(cem_pages)} cemetery page(s)")
    print(f"  search: {n_groups} surname files (largest {sizes[-1] // 1024} KB, median "
          f"{sizes[len(sizes) // 2] // 1024} KB), surname list {names_size // 1024} KB")
    print(f"  sitemap: {n_urls} URLs; robots.txt, llms.txt, 404.html")


if __name__ == "__main__":
    main()
