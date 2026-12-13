# Psychedelic Explorer

**https://billtribble.github.io/psychedelic-explorer/**

An interactive world map and chronological timeline of archaeological, historical, and ethnographic evidence for psychedelic and entheogenic plant use around the world — from Upper Paleolithic cave art (c. 21,500 BP) to living ritual traditions.

## Features

- **56 global sites & traditions** spanning rock art, burials, chemical residue analyses, artifacts, ancient texts, and ethnographic practices.
- **Smooth map flights**: choosing a site flies along a single van Wijk & Nuij arc from wherever you are, pulling out only far enough to show both places, highlighting the destination country and settling at regional coastline/border scale. Left alone for 5 seconds on first load, the map flies into the first stop, Tassili n'Ajjer.
- **Non-linear chronological timeline**: plots all 56 sites on a logarithmic years-before-present axis. Step through the tour at your own pace with **Prev / Next** (`←` / `→`), from Tassili n'Ajjer to the present, with the weak-evidence pre-Tassili sites at the end.
- **Scholarly nuance & Disputed flags**: contested claims (such as the Tassili "mushroom shaman", Selva Pascuala, or Eleusis ergot hypothesis) remain in the atlas with an amber **Disputed** badge explaining the debate.
- **Rich detail panels & lightbox**: site/artifact photography, plant cards with active compounds and Wikipedia links, **Other Routes to Altered States** (fasting, drumming, darkness, pilgrimage, hypoxia… each marked documented or hypothesis), key findings, scholarly references, and full image attributions.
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
