# Store Intelligence Twin

A demonstration digital twin of a retail pharmacy estate, built for a CVS Health conversation. One tool, from the national map down to a single shelf, answering the eleven things the insights team asked to see.

**All data is synthetic.** Stores, people, phone numbers and figures are generated from a seeded model. Nothing here is CVS data.

Live: https://experis-ds.github.io/cvstwin/

## What it shows

| Asked for | Where it lives |
|---|---|
| Locked product interactions: approaches, dwell, basket, colleague response | Store twin › Locked cases (6); Dashboard › Locked cases |
| Out-of-stocks (aisles and end caps) and inventory | Store twin › Aisles (3), End caps (4); Dashboard › Out-of-stocks |
| Wait times: staffed, self-checkout, pharmacy, drive-thru, photo | Store twin › Checkout (2), Pharmacy (7), Services (8); Dashboard › Wait times |
| Traffic in and out, time in store, by hour and weekday | Store twin › Traffic (1); Dashboard › Traffic |
| Signage compliance to the SKU | Store twin › Aisles › Shelf; Dashboard › Signage; Resets & signage page |
| Category, end-cap and seasonal engagement | Dashboard › Category engagement; Store twin › Seasonal (5) |
| Monitoring assortment resets | Resets & signage page |
| Overlays: events, cold and flu, storm and weather | Map chips; Signals menu; Dashboard › Around the stores |
| Filters: N/S vs. drive aisle, area type, in Target, multi-level, MinuteClinic, drive-thru, 24-hour, photo lab | One filter row on the map, dashboard and resets |
| Store cleanliness alerts | Store twin › Conditions (9); Dashboard › Store conditions |
| Test versus control | Tests page, with a builder that matches controls |
| Basket, cart and colleague cameras | Camera tab in every zone lists the feeds it reads |

## Seats

The role switcher (top right, or `V`) changes scope, lead measures and what you can do.

| Seat | Scope | Opens on |
|---|---|---|
| Store manager | One store | The twin |
| District leader | A district | The map |
| Region director | A region | The map |
| Executive (the default) | All stores | The map |
| Merchandising, Pharmacy operations, Asset protection, Insights | All stores | The dashboard |

Every number opens its chart (30 days, weekday pattern, peers) and names its owner. Every owner can be messaged, called, paged, tasked or visited; what was sent is in Activity.

## The dashboard chart

Each topic opens on one chart you can re-cut. The filter row above it decides which stores are in (region, area type, layout, services); the chart's own controls decide how to look at them.

| Control | Choices |
|---|---|
| Measure | Any of the 16 measures; the topic's own come first |
| Split by | Region, market, district, area type, layout, store |
| View | Compare (ranked, with target, change and a 30-day run per row), Trend, Heatmap, Table |
| Period | Today, 7 days, 30 days |

Click a region, market or district row to drill into it; click an area type or layout row to filter the page to it; click a store row to open its twin. The headline always reads the selection against its target, the period before and the rest of the estate. When a split cannot separate a seat's stores (a district asked "by region"), the chart widens to the estate and marks the seat's own row. The Ask bar sets these same controls and filters from a typed question.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check and build to dist/
npm test             # Playwright smoke tests
```

Pushing to `main` deploys to GitHub Pages (`.github/workflows/pages.yml`).

The top bar is unbranded. To show a client name and mark beside the product name, set `client` in `src/config/catalog.json`.

The tool opens on an access screen. `access.sha256` in the same file is the SHA-256 of the lower-cased code (`printf '%s' 'yourcode' | shasum -a 256`); leave it empty for no screen. The check runs in the browser, so treat it as a courtesy gate, not security.

The downloads icon in the top bar lists `downloads` from the same file: each entry is an `href` and whether it downloads (a PDF in `public/downloads`) or opens in a new tab (the interactive deck). Replace the PDFs there when the deck or one-pager changes.

The briefing text and the Ask bar use an Anthropic model through `api/narrate.ts` when `ANTHROPIC_API_KEY` is set on a host with serverless functions. Without it (GitHub Pages) they fall back to templates and a local parser, and nothing breaks.

## Deep links

`?role=` `&page=twin|dashboard|resets|experiments` `&store=` `&zone=` `&tab=live|detail|camera|actions|why` `&topic=<dashboard topic>` `&ask=<question>` `&scenarios=winterStorm,fluSurge` `&overlays=weather,flu,events` `&hour=` `&lens=<kpi>` `&exp=` `&reset=` `&activity` `&tour` `&fast`

## Moving around

| | Map | Store |
|---|---|---|
| Drag | Moves the map with your hand | Looks around: drag right to look right |
| Scroll: mouse wheel or two fingers | Zooms about the pointer | Walks through the store |
| Pinch | Zooms about the pointer | Moves closer or further |
| Shift-drag or right-drag | | Slides the view |
| Buttons | Zoom in, zoom out, Whole country | Reset view |

In a store, `?mouse=grab` switches drag so the store follows the hand instead.

## Keys

`1`–`9` zones · `M` map · `D` dashboard · `B` resets · `X` tests · `V` next seat · `N` activity · `S` signals · `L` labels · `O` orbit · `R` reset camera · `P` tour · `Esc` back

## Where things are

| Path | What |
|---|---|
| `src/config/*.json` | Zones, metrics, signals, catalog, curated stores |
| `src/data/` | The synthetic model: stores, KPIs, roll-ups, people, roles, resets, tests, query engine |
| `src/twin/`, `src/three/` | Parametric store layout and line-art rendering |
| `src/map/` | National map |
| `src/vision/` | Camera frames rendered from the twin, with detections |
| `src/ui/` | Chrome, rail, drawer, dashboard, lens, reach, resets, tests |
| `src/presenter/` | Tour and hotkeys |

See `EXTENDING.md` to change stores, measures or seats, `STYLE.md` for the design rules and `DEMO_SCRIPT.md` for a ten-minute walkthrough.

## Notes on branding

The single signal colour is CVS red (`#CC0000`). The wordmark is set as text; no CVS logo artwork is included. The font stack asks for CVS Health Sans first and falls back to Source Sans 3 (bundled, SIL Open Font License).
