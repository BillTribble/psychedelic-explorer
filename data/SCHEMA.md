# Site record schema — `data/sites/<id>.json`

One JSON file per site. `tools/build_data.py` merges them (sorted by `dateStart`) into `js/sites-data.js`.
Years are integers: **negative = BCE**, positive = CE (no year 0; `-60000` = 60,000 BP is fine — just be consistent: convert BP to BCE as `-(BP - 1950)`).

```jsonc
{
  "id": "tel-arad",                         // = filename, kebab-case
  "name": "Tel Arad shrine",
  "altNames": ["Arad fortress shrine"],
  "country": "Israel",
  "countryCode": "376",                    // ISO 3166-1 NUMERIC, zero-padded string (world-atlas ids) — used to highlight the country
  "region": "Negev",
  "lat": 31.2804, "lon": 35.1253,          // decimal degrees, site itself (cave, tomb, temple); 4 dp
  "locationPrecision": "exact",            // "exact" | "approximate" (textual/ethnographic traditions)
  "dateStart": -760, "dateEnd": -715,      // integer years, BCE negative
  "dateLabel": "c. 760–715 BCE",           // human label
  "category": "residue",                   // "rock-art" | "burial" | "residue" | "artifact" | "textual" | "ethnographic"
  "evidence": "strong",                    // "strong" | "moderate" | "weak"
  "disputed": false,
  "disputeNote": "",                       // one sentence if disputed: who disputes what, and why
  "summary": "2–3 sentence overview for the card.",
  "details": ["Paragraph 1 (what was found, by whom, when excavated/analysed).", "Paragraph 2 (method, e.g. GC-MS residue analysis).", "Paragraph 3 (significance / interpretation)."],
  "findings": ["Short bullet of a concrete find", "..."],
  "plants": [
    {
      "common": "Cannabis", "scientific": "Cannabis sativa",
      "compounds": ["THC", "CBD"],
      "wikipedia": "https://en.wikipedia.org/wiki/Cannabis",
      "image": { /* Image object, a photo of the plant itself */ }
    }
  ],
  "otherRoutes": [                         // optional, default []: non-drug routes to altered states at this site / tradition
    {
      "name": "Multi-day fasting",
      "note": "One or two sentences: what, and the source or scholar behind it.",
      "basis": "documented"                // "documented" (attested in texts, ethnography or the archaeology) | "hypothesis" (scholarly proposal)
    }
  ],
  "images": [ /* 1–4 Image objects: the cave art / artifacts / site itself, most important first */ ],
  "wikipedia": [ { "title": "Tel Arad", "url": "https://en.wikipedia.org/wiki/Tel_Arad" } ],   // ≥1, site article first
  "references": [ { "title": "Arie et al. 2020, Tel Aviv 47(1)", "url": "https://doi.org/10.1080/03344355.2020.1732046" } ]
}
```

Shown in the panel as **Other Routes to Altered States**, directly below *Plants & Substances* (even when `plants` is empty):
fasting, sleep deprivation, rhythmic drumming / dance, chanting, darkness and sensory deprivation, cave acoustics,
heat / smoke enclosures, pilgrimage exhaustion, hypoxia, bloodletting, purgation. Mark scholarly proposals as `"hypothesis"`.

## Image object

```jsonc
{
  "file": "File:Tel Arad Holy of Holies.jpg",   // exact Wikimedia Commons file title
  "page": "https://commons.wikimedia.org/wiki/File:Tel_Arad_Holy_of_Holies.jpg",
  "src": "https://upload.wikimedia.org/wikipedia/commons/thumb/.../960px-....jpg", // thumburl from the API (iiurlwidth=960)
  "caption": "Holy of holies with the two altars",
  "credit": "Artist name (plain text, HTML stripped)",
  "license": "CC BY-SA 4.0"
}
```

Get these from the Commons API (always send a User-Agent):
```
curl -s -A "PsychedelicExplorer/1.0 (https://github.com/BillTribble/psychedelic-explorer)" \
 "https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=960&titles=File:NAME.jpg"
```
`thumburl` → `src`, `descriptionurl` → `page`, `extmetadata.Artist` → `credit` (strip HTML), `extmetadata.LicenseShortName` → `license`.
Only freely licensed Commons files (CC / public domain). Never hotlink non-Commons images.

Images are **cached into the repo by GitHub Actions** (`tools/cache_images.py` → `img/<site-id>/…`, mapping in `js/image-manifest.js`). The app uses the cached copy and falls back to `src`.
