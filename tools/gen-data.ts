/**
 * Data generator: writes the synthetic estate to data/ as JSON so it can be
 * inspected, diffed or handed to another tool.
 *   npx tsx tools/gen-data.ts [--hour 17.25] [--scenarios winterStorm,fluSurge]
 * Everything is deterministic and seeded: the same inputs give the same files.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ALL_STORES, CURATED_STORES, MARKETS, DISTRICTS } from '../src/data/stores';
import { storeSnapshot, ZONES, SCENARIOS } from '../src/data/metrics';
import { storeNodes, readKpi, KPI_IDS } from '../src/data/rollup';
import { EVENTS, WEATHER } from '../src/data/world';
import { RESETS, resetRollup } from '../src/data/resets';
import { EXPERIMENTS, experimentRead, experimentSeries } from '../src/data/experiments';
import { buildLayout } from '../src/twin/layout';

const args = process.argv.slice(2);
const arg = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const hour = Number(arg('--hour', '17.25'));
const scenarios = arg('--scenarios', '').split(',').filter(Boolean);
const out = 'data';
mkdirSync(out, { recursive: true });
const w = (name: string, obj: unknown) => writeFileSync(`${out}/${name}`, JSON.stringify(obj, null, 1));

const nodes = storeNodes(hour, scenarios);
w('estate.json', { hour, scenarios, stores: ALL_STORES.length, markets: MARKETS.length, districts: DISTRICTS.length, kpis: Object.fromEntries(KPI_IDS.map((k) => [k, Number(readKpi(nodes, k).raw.toFixed(2))])) });
w('stores.json', ALL_STORES.map((s) => ({ id: s.id, number: s.number, name: s.name, market: s.market, district: s.district, region: s.region, area: s.area, layout: s.layout, features: s.features, lat: s.lat, lng: s.lng })));
w('nodes.json', nodes.map((n) => ({ id: n.store.id, urgency: Number(n.urgency.toFixed(3)), worst: n.worst, ...Object.fromEntries(Object.entries(n.kpis).map(([k, v]) => [k, Number.isNaN(v) ? null : Number(v.toFixed(2))])) })));
w('events.json', EVENTS);
w('weather.json', WEATHER);
w('zones.config.json', ZONES);
w('scenarios.config.json', SCENARIOS);
w('resets.json', RESETS.map((p) => { const r = resetRollup(p, nodes, 10); return { id: p.id, name: p.name, due: p.due, inScope: r.inScope, completion: Number(r.completion.toFixed(1)), verified: r.verified, behind: r.behind, hoursLeft: r.hoursLeft }; }));
w('tests.json', EXPERIMENTS.map((e) => ({ id: e.id, name: e.name, kpi: e.kpi, read: experimentRead(e), series: experimentSeries(e) })));
for (const store of CURATED_STORES) {
  const ctx = { store, hour, scenarios };
  w(`${store.id}.metrics.json`, storeSnapshot(ctx));
  const layout = buildLayout(store);
  w(`${store.id}.layout.json`, { ...layout, anchors: Object.fromEntries(Object.entries(layout.anchors).map(([k, v]) => [k, v.toArray()])) });
}
console.log(`wrote ${out}/ for ${ALL_STORES.length} stores at hour ${hour}${scenarios.length ? ` with ${scenarios.join(', ')}` : ''}`);
