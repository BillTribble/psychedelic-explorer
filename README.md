# Psychedelic Explorer

**https://billtribble.github.io/psychedelic-explorer/**

An interactive world map and chronological timeline of archaeological, historical, and ethnographic evidence for psychedelic and entheogenic plant use around the world — from Paleolithic caves (c. 73,000 BP) to living ritual traditions.

## Features

- **64 global sites & traditions** spanning rock art, burials, chemical residue analyses, artifacts, ancient texts, and ethnographic practices.
- **Three-stage map flight** (`World → Country → Site`): clicking Play (or any site) smoothly zooms out to the whole world using van Wijk & Nuij interpolation, highlights the country, and zooms in to the exact site or approximate region.
- **Non-linear chronological timeline**: plots all 64 sites on a logarithmic years-before-present axis with Play/Pause (`Space`), Prev/Next (`←`/`→`), speed controls (`0.5×` / `1×` / `2×`), category filters, and a **Disputed** filter.
- **Scholarly nuance & Disputed flags**: contested claims (such as the Shanidar "flower burial", Tassili "mushroom shaman", or Eleusis ergot hypothesis) remain in the atlas with an amber **Disputed** badge explaining the debate.
- **Rich detail panels & lightbox**: site/artifact photography, plant cards with active compounds and Wikipedia links, key findings, scholarly references, and full image attributions.
- **CI-cached Wikimedia Commons imagery**: a GitHub Actions workflow ([cache-images.yml](.github/workflows/cache-images.yml)) mirrors every referenced Commons thumbnail locally into `img/` and generates `js/image-manifest.js`, preventing broken external links while keeping pulls light via partial clone / sparse checkout.

## Local Development

Zero build step, zero npm runtime dependencies:

```bash
python3 tools/build_data.py   # merge data/sites/*.json -> js/sites-data.js
python3 tools/check_data.py   # validate every site record against data/SCHEMA.md
python3 serve.py              # http://127.0.0.1:8775/
```

## Credits & Data Sources

- **Map geometry**: [Natural Earth](https://www.naturalearthdata.com/) 1:50m countries (public domain) via [world-atlas](https://github.com/topojson/world-atlas).
- **Images**: Wikimedia Commons contributors (individual credits and CC / public-domain licences are shown on every image and stored in `data/sites/*.json`).
- **Articles & references**: [Wikipedia](https://en.wikipedia.org/) and the peer-reviewed archaeological, archaeobotanical, and ethnographic literature cited in each site record.
