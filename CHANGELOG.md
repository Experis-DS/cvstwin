# Changelog

## 0.3.4 — Access code

- The tool opens on an access screen. The code is remembered in the browser after the first entry. Only its SHA-256 is stored, in `access.sha256` in `src/config/catalog.json`; leave that empty to remove the screen.
- This is a courtesy gate, not security: the check runs in the browser and the site's files, including the PDFs in `downloads/`, stay reachable by direct link.

## 0.3.3 — The deck, live

- The downloads menu also opens the interactive deck in a new tab. Entries in `downloads` (`src/config/catalog.json`) are now `href` plus `download: true|false`.

## 0.3.2 — Downloads

- A downloads icon in the top bar opens the collateral: the deck (PDF, 16 slides) and the one-pager (PDF). Files are in `public/downloads`; the list is `downloads` in `src/config/catalog.json`.

## 0.3.1 — Unbranded top bar, louder Tour

- The client mark and name are gone from the top bar; the product name stands alone. Set `client` in `src/config/catalog.json` to brand it again.
- Tour is now a full red button, larger and bold.

## 0.3.0 — A chart you can re-cut

- Every dashboard topic opens on one customisable chart: pick the measure, split by region, market, district, area type, layout or store, and read it as a ranked comparison, a trend, a heatmap or a table, over today, 7 days or 30 days.
- Each row carries its value, its change against the period before and its 30-day run. The headline reads the selection against its target, the period before and the rest of the estate, beside a 30-day trend.
- Rows drill down: region to market to district to store to the twin. Area type and layout rows filter the page.
- A region filter joins the store-type chips; the filter row applies to every chart on the page.
- A typed question now sets these same controls and filters instead of drawing a separate answer. A seat too small for the split asked for (a district, "by region") is shown against the whole estate with its own row marked and its stores listed.
- The synthetic model gives markets, districts and regions real differences on every measure, so roll-ups by place have something to say.
- Escape closes an open menu without also leaving the page.
- Removed the two dashboard charts the new one supersedes (locked-case response by area type, the single wait-time trend).

## 0.2.1 — Scroll zooms

- Every first load opens on the whole-country map, whatever seat is in the link. Switching seats is what zooms to a district or region.
- Scrolling always zooms the map about the pointer: mouse wheel, two fingers on a trackpad, or pinch. Each kind of device is scaled to feel the same. Drag pans.
- Store view input is back to how it was in 0.1.0: drag looks around camera-style, scroll walks through. The 0.2.0 change to that is reverted.

## 0.2.0 — Simpler first view

- Opens on the whole-country map (Executive seat), fitted to the window and refitted on resize.
- Map gestures rebuilt: drag tracks the hand one to one at any zoom, two fingers pan, pinch or wheel zooms, no snapping back. Zoom buttons and a Whole country button.
- Store view drag changed to follow the hand (reverted in 0.2.1).
- Map side panel halved: four numbers and the four stores that need someone. Overlays start off; city labels appear as you zoom.
- Dashboard shows one topic at a time beside an eleven-row summary, instead of eleven cards on one page.
- The day scrubber appears in a store only.

## 0.1.0 — First CVS build

- Forked from the retail twin (v0.7.2) and rebuilt around eleven priorities: locked cases, out-of-stocks, wait times, traffic, signage, category engagement, resets, overlays, filters, store conditions, test versus control.
- Parametric pharmacy store: N/S or drive-aisle gondolas, end caps, seasonal, locked cases, front end and self-checkout, pharmacy with drive-thru, MinuteClinic, photo, in-Target and multi-level variants.
- About 9,000 synthetic stores in districts and regions; six with full twins.
- Eight seats with their own scope, lead measures and permissions.
- Dashboard with a plain-language Ask bar; a chart lens behind every number.
- Reach: message, call, email, page, task or visit from any issue; shared Activity feed.
- Resets and signage page; Tests page with a control-matching builder.
- CVS red, text wordmark, Source Sans 3 fallback for CVS Health Sans.
