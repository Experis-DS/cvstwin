import { useMemo } from 'react';
import { useApp, type LensTarget } from '../state/store';
import { useScope } from '../scene/useWorldData';
import { STYLE } from '../style/tokens';
import { KPI_META, formatKpi, readKpi, severity, statusOf, aggregate, groupBy, type KpiId, type StoreNode } from '../data/rollup';
import { kpiTrend, dowPattern } from '../data/dataset';
import { waitSeries } from '../data/domain';
import { storeById, describeFilters, describeStore } from '../data/stores';
import { zoneForKpi } from '../data/links';
import { anchorStore, can, peerDimension } from '../data/roles';
import { zoneById, fmtHour, OPEN_HOUR } from '../data/metrics';
import { Icon, StatusMark, fmtInt } from './kit';
import { LineChart, RankedRows, Columns, Legend, type RankRow } from './viz';
import { VIZ } from '../style/tokens';
import { PersonChip, ownersFor } from './Reach';

/**
 * The lens: the chart behind any number. Click a KPI anywhere — the rail,
 * a beacon's drawer, a map card, a dashboard tile — and it opens here, in
 * the scope it was clicked in: thirty days, the weekly rhythm, today by the
 * hour where the number is a store's, and how the peers compare. From here
 * it is one click to the place in the twin and to the person who owns it.
 */

export function LensNumber({ target, children, style, title }: { target: LensTarget; children: React.ReactNode; style?: React.CSSProperties; title?: string }) {
  const open = useApp((s) => s.openLens);
  return (
    <button className="lens" onClick={() => open(target)} title={title ?? `Open the chart for ${KPI_META[target.kpi].label}`} style={style}>
      {children}
    </button>
  );
}

function download(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => (typeof c === 'string' && /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function Lens() {
  const lens = useApp((s) => s.lens);
  const close = useApp((s) => s.closeLens);
  const scenarios = useApp((s) => s.scenarios);
  const hour = useApp((s) => s.hour);
  const roleId = useApp((s) => s.role);
  const flyIn = useApp((s) => s.flyIn);
  const setPage = useApp((s) => s.setPage);
  const say = useApp((s) => s.say);
  const page = useApp((s) => s.page);
  const { nodes, view, scope, filters, filtered } = useScope();

  const data = useMemo(() => {
    if (!lens) return null;
    const meta = KPI_META[lens.kpi];
    const store = lens.storeId ? storeById(lens.storeId) : undefined;
    const set: StoreNode[] = store ? nodes.filter((n) => n.store.id === store.id) : view;
    const stores = set.map((n) => n.store);
    const byId = new Map(nodes.map((n) => [n.store.id, n]));
    const read = readKpi(set, lens.kpi);
    const trend = kpiTrend(lens.kpi, stores, 30, scenarios, byId);
    const dow = dowPattern(lens.kpi, stores, scenarios);
    // Peers: a store against its district; a district's stores; a region's districts; the estate's regions.
    let peers: RankRow[] = [];
    let peerTitle = '';
    const fmt = (v: number) => formatKpi(meta, v);
    const flagged = (v: number) => severity(meta, v) > 0;
    if (store) {
      const list = nodes.filter((n) => n.store.district === store.district && !Number.isNaN(n.kpis[lens.kpi]));
      peerTitle = `Stores in ${store.district}`;
      peers = list.map((n) => ({ key: n.store.id, label: n.store.name.replace(`${n.store.market} `, ''), value: n.kpis[lens.kpi], highlight: n.store.id === store.id, flagged: flagged(n.kpis[lens.kpi]), onClick: () => flyIn(n.store.id, { zoneId: zoneForKpi(lens.kpi) }) }));
    } else {
      const dim = peerDimension(scope);
      peerTitle = dim === 'store' ? `Stores in ${scope.label}` : dim === 'district' ? `Districts in ${scope.label}` : 'Regions';
      if (dim === 'store') peers = view.filter((n) => !Number.isNaN(n.kpis[lens.kpi])).map((n) => ({ key: n.store.id, label: n.store.name.replace(`${n.store.market} `, ''), value: n.kpis[lens.kpi], flagged: flagged(n.kpis[lens.kpi]), onClick: () => flyIn(n.store.id, { zoneId: zoneForKpi(lens.kpi) }) }));
      else
        peers = [...groupBy(view, (n) => (dim === 'district' ? n.store.district : n.store.region)).entries()]
          .map(([k, list]) => {
            const v = aggregate(list, lens.kpi) / (meta.agg === 'sum' ? list.length : 1);
            return { key: k, label: k, value: v, sub: `${fmtInt(list.length)} stores`, flagged: flagged(v) };
          })
          .filter((r) => !Number.isNaN(r.value));
    }
    peers.sort((a, b) => (meta.better === 'high' ? a.value - b.value : b.value - a.value));
    const shown = peers.slice(0, 12);
    const me = peers.find((p) => p.highlight);
    if (me && !shown.includes(me)) shown.splice(shown.length - 1, 1, { ...me, note: `#${peers.indexOf(me) + 1} of ${peers.length}` });
    // Today by the hour, for a store's wait-type metric.
    const intraday = store && lens.zoneId && lens.metricId && zoneById(lens.zoneId)?.metrics.some((m) => m.id === lens.metricId) ? waitSeries(store, { zoneId: lens.zoneId, metricId: lens.metricId }, scenarios) : null;
    return { meta, store, set, read, trend, dow, peers: shown, peerCount: peers.length, peerTitle, intraday, fmt };
  }, [lens, nodes, view, scope, scenarios, flyIn]);

  if (!lens || !data) return null;
  const { meta, store, read, trend, dow, peers, peerCount, peerTitle, intraday, fmt } = data;
  const scopeLine = store ? `${store.name} #${store.number} · ${describeStore(store)}` : `${scope.label} · ${fmtInt(data.set.length)} stores${filtered ? ` · ${describeFilters(filters)}` : ''}`;
  const zoneId = zoneForKpi(lens.kpi);
  const twinStore = store ?? (data.set.length ? [...data.set].sort((a, b) => severity(meta, b.kpis[lens.kpi]) - severity(meta, a.kpis[lens.kpi]))[0].store : anchorStore(scope));
  const perStore = meta.agg === 'sum' ? read.raw / Math.max(1, read.reporting) : read.raw;
  const tfmt = (v: number) => formatKpi(meta, v, meta.unit === '%' || meta.unit === 'min' ? 1 : 0);
  const today = (new Date().getDay() + 6) % 7; // Monday-first index
  const nowIdx = Math.max(0, Math.min((intraday?.length ?? 1) - 1, Math.round(hour - OPEN_HOUR)));
  const owners = ownersFor(lens.kpi, store);
  const context = { storeId: store?.id, zoneId, kpi: lens.kpi, subject: `${meta.label}: ${read.value} ${store ? `at ${store.name}` : `across ${scope.label}`}`, body: `${meta.label} is ${read.value} (${read.delta}) ${store ? `at ${store.name} #${store.number}` : `across ${scope.label}`} as of ${fmtHour(hour)}.${read.flagged ? ` ${fmtInt(read.flagged)} of ${fmtInt(read.reporting)} stores are past the threshold.` : ''}\n\nCan we talk through what is driving it?`, attach: `30-day chart, ${meta.short}` };

  return (
    <aside className="float rise" role="dialog" aria-label={`${meta.label} chart`} style={{ position: 'fixed', top: 64, right: page === 'twin' ? 462 : 16, bottom: page === 'twin' ? 80 : 14, width: 470, zIndex: 85, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <header style={{ padding: '14px 16px 12px', borderBottom: `1px solid ${STYLE.rule}` }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>{meta.area}</div>
            <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{meta.label}</div>
            <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 1 }}>{scopeLine}</div>
          </div>
          <button className="btn ghost sm" onClick={close} aria-label="Close chart">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginTop: 10 }}>
          <span className="pnum" style={{ fontSize: 38, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1 }}>{read.value}</span>
          <span style={{ fontSize: 13, color: STYLE.textMuted }}>{read.delta}</span>
          <span style={{ marginLeft: 'auto' }}>
            <StatusMark status={statusOf(meta, perStore)} withLabel />
          </span>
        </div>
        {!store && read.reporting > 1 && (
          <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 4 }}>
            {fmtInt(read.flagged)} of {fmtInt(read.reporting)} stores past the {meta.better === 'high' ? 'floor' : 'limit'} of {formatKpi(meta, meta.warn)}
          </div>
        )}
      </header>

      <div className="scroll" style={{ flex: 1, padding: '14px 16px 16px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', rowGap: 20, alignContent: 'start' }}>
        {intraday && (
          <section>
            <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>Today, hour by hour</h3>
            <div style={{ marginBottom: 6 }}>
              <Legend items={[{ label: 'Today', color: VIZ.series1, line: true }, { label: 'Typical for this weekday', color: VIZ.context, line: true, dashed: true }]} />
            </div>
            <LineChart labels={intraday.map((p) => p.label)} series={[{ key: 'Today', values: intraday.map((p) => p.today) }, { key: 'Typical', values: intraday.map((p) => p.typical), muted: true, dashed: true }]} format={tfmt} nowIndex={nowIdx} target={{ value: meta.warn, label: `${meta.better === 'high' ? 'floor' : 'promise'} ${formatKpi(meta, meta.warn)}` }} height={170} xEvery={3} />
          </section>
        )}
        <section>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Last 30 days{meta.agg === 'sum' && !store ? ', per store' : ''}</h3>
          <LineChart labels={trend.map((p) => p.label)} series={[{ key: meta.short, values: trend.map((p) => p.value) }]} format={tfmt} target={{ value: meta.target, label: `target ${formatKpi(meta, meta.target)}` }} height={170} area />
        </section>
        <section>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>By day of week</h3>
          <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 2 }}>Mean of the last four weeks. Today is marked.</div>
          <Columns data={dow.map((d) => ({ label: d.label, value: d.value }))} format={tfmt} highlight={today} height={120} />
        </section>
        {peers.length > 1 && (
          <section>
            <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>{peerTitle}</h3>
            <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 6 }}>
              Worst first{peerCount > peers.length ? `, ${peers.length} of ${fmtInt(peerCount)} shown` : ''}. The tick is the target; a red mark is past the threshold.
            </div>
            <RankedRows rows={peers} format={fmt} target={meta.target} labelWidth={170} />
          </section>
        )}
        <section>
          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Who owns this</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {owners.map((p) => (
              <PersonChip key={p.id} person={p} context={context} />
            ))}
          </div>
        </section>
      </div>

      <footer style={{ display: 'flex', gap: 8, padding: '12px 16px', borderTop: `1px solid ${STYLE.rule}`, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => flyIn(twinStore.id, { zoneId })} title={`${zoneById(zoneId)?.name} at ${twinStore.name}`}>
          <Icon name="cube" size={14} color="#fff" />
          {store ? 'Show me in the store' : 'Open the worst store'}
        </button>
        {page !== 'dashboard' && (
          <button className="btn" onClick={() => setPage('dashboard')}>
            <Icon name="chart" size={14} />
            Dashboard
          </button>
        )}
        {can(roleId, 'export') && (
          <button
            className="btn"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              download(`${lens.kpi}-${(store?.id ?? scope.label).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-30d.csv`, [['day', meta.label], ...trend.map((p) => [p.label, Number.isNaN(p.value) ? '' : Number(p.value.toFixed(2))])]);
              say('Exported 30 days as CSV');
            }}
          >
            <Icon name="download" size={14} />
            Export
          </button>
        )}
      </footer>
    </aside>
  );
}

export type { KpiId };
