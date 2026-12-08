# Extending

Everything that makes this "CVS" is configuration or a small data module.

| To change | Edit |
|---|---|
| Zones in a store, their metrics, thresholds, actions | `src/config/zones.json` |
| Signals (storm, flu, events) and what they move | `src/config/scenarios.json` |
| Categories, SKUs, locked cases, sign types, camera sources | `src/config/catalog.json` |
| The six stores with full twins | `src/config/stores.json` |
| Estate size, markets, districts, store attributes | `src/data/stores.ts` |
| Estate KPIs and how signals shape them | `src/data/rollup.ts` |
| Seats: scope, lead measures, permissions | `src/data/roles.ts` |
| The directory (replace with a real one) | `personFor` in `src/data/people.ts` |
| Reset programs | `src/data/resets.ts` |
| Tests | `src/data/experiments.ts` |
| Store geometry | `src/twin/layout.ts`, `src/three/props/geometry.ts` |
| Accent colour | `VITE_ACCENT` or `?accent=hex` |

## Connecting real data

- **KPIs**: replace `storeKpis` and `storeSnapshot` with reads from the vision platform and POS. The UI only needs the `Kpis` record per store and a `ZoneSnapshot` per zone.
- **Camera frames**: set `vision.feed` in `catalog.json` to a URL pattern; `src/vision/frames.ts` will request real frames instead of rendering them.
- **Messages and tasks**: `send` in `src/state/store.ts` is the single exit point. Post to Teams, the task system or the handheld queue there.
- **Narrative and Ask**: `api/_narrate.ts` holds the prompts; set `ANTHROPIC_API_KEY`.

## Adding a measure

1. Add a metric to a zone in `zones.json` with `"kpi": "<id>"` if it rolls up.
2. Add the KPI to `KPI_IDS` and `KPI_META` in `rollup.ts` and compute it in `storeKpis`.
3. It appears in the lens, the Ask bar and exports automatically. Add it to a seat's `focus` to lead the rail.
