# City of Vancouver data used by the map screen

Contains information licensed under the [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/).

| File | What | Source | Retrieved |
| --- | --- | --- | --- |
| `local-area-boundary.geojson` | The 22 local area boundaries, unmodified | City of Vancouver open data portal, dataset [Local area boundary](https://opendata.vancouver.ca/explore/dataset/local-area-boundary/information/), GeoJSON export. The portal gives its last change as 2023-06-24 and says the boundaries do not change | 2026-12-24 |
| `population-2016.json` | Population and private households per local area, 2016 Census | The City's file `CensusLocalAreaProfiles2016.csv` (dataset [Census local area profiles 2016](https://opendata.vancouver.ca/explore/dataset/census-local-area-profiles-2016/information/)), rows 1 and 150. Data: Statistics Canada, Census 2016, custom order for City of Vancouver Local Areas | 2026-12-24 |

Two things to know about the census file:

- It was read from an Internet Archive capture dated 2026-08-04, because the City's file server refuses automated requests. The capture's URL is in the JSON.
- It is the 2016 census. The City lists a 2021 profile, but its file could not be downloaded the same way and no archived copy exists. The figures are used only for the order-of-magnitude reasoning in `docs/crowd-map-proposal.md`, where five years makes no difference to the conclusion.

`scripts/make-areas.mjs` turns the boundary file into the simplified shapes in `src/app/crowd/areas-geo.ts` (equirectangular projection, Douglas-Peucker at about 22 m). The shapes are for a thumbnail map and should not be used to decide which area an address is in.

The licence does not grant any right to use the City's name or marks to suggest endorsement. This project is not affiliated with the City of Vancouver.
