# Food library: license and sources

`data/foods.tsv.gz` is the openCalory food catalog (version 2026.11.25, 130,362 foods) converted into Griffin's compact format by `build/build_foods.py`. Only the format and the fields changed. The micronutrient columns were dropped, and per-serving foods were restated per 100 g.

- **Source:** openCalory, `public/data/food-catalog.db.gz`, https://github.com/NathanP278/openCalory
- **License:** Open Database License (ODbL) v1.0, https://opendatacommons.org/licenses/odbl/1-0/. This file is a derivative database and is offered under the same license. Anyone may copy, change and share it if they keep this notice and share any changed version under the ODbL.
- **Upstream datasets, as listed in openCalory's DATA_LICENSES.md:**
  - USDA FoodData Central (Foundation, SR Legacy, FNDDS, Branded): CC0 / public domain
  - Health Canada Canadian Nutrient File: Open Government Licence – Canada
  - Open Food Facts: ODbL-1.0
  - openCalory curated regional and restaurant packs: ODbL-1.0 / CC0-1.0

To rebuild, download openCalory's catalog and run `python3 build/build_foods.py food-catalog.db.gz data/foods.tsv.gz`, then bump `CAT_URL` in `js/nutrition.js`.
