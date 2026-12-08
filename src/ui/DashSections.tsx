import { useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../state/store';
import { STYLE, ACCENT, VIZ } from '../style/tokens';
import { KPI_META, readKpi, formatKpi, aggregate, groupBy, severity, type KpiId, type StoreNode } from '../data/rollup';
import { kpiTrend } from '../data/dataset';
import { lockedFunnel, trafficGrid, topGaps, signageByType, topSignIssues, categoryEngagement, HOURS, DOW_LABEL, CAUSE_TEXT, type GapCause } from '../data/domain';
import { RESETS, resetRollup } from '../data/resets';
import { EXPERIMENTS, experimentRead } from '../data/experiments';
import { EVENTS, FLU_LEVELS, fluByRegion } from '../data/world';
import { FEATURES, AREAS, type StoreFilters } from '../data/stores';
import { SCENARIOS, fmtHour } from '../data/metrics';
import { personFor } from '../data/people';
import { zoneForKpi } from '../data/links';
import type { Scope } from '../data/roles';
import { Icon, StatusMark, fmtInt } from './kit';
import { Funnel, Heatmap, LineChart, MeterList, RankedRows, SegBar, Columns } from './viz';
import { LensNumber } from './Lens';
import { PersonChip, ownerOfArea } from './Reach';

/** What every dashboard section needs to know about the slice it is drawing. */
export interface Slice {
  view: StoreNode[];
  scope: Scope;
  scenarios: string[];
  hour: number;
  /** Stable key for this scope and filter set, so its synthetic texture does not change between renders. */
  seed: string;
}

const th: React.CSSProperties = { fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: 'right', padding: '0 0 6px 10px', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { fontSize: 13.5, textAlign: 'right', padding: '7px 0 7px 10px', borderTop: `1px solid ${STYLE.rule}`, whiteSpace: 'nowrap' };
const left: React.CSSProperties = { textAlign: 'left', paddingLeft: 0, whiteSpace: 'normal' };

export function Card({ id, title, priority, span, children, action }: { id: string; title: string; priority: string; span: number; children: ReactNode; action?: ReactNode }) {
  return (
    <section id={`sec-${id}`} className="card" style={{ gridColumn: `span ${span}`, padding: '16px 18px 18px', minWidth: 0, scrollMarginTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12 }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</h2>
        <span style={{ fontSize: 12.5, color: STYLE.textFaint }}>{priority}</span>
        {action && <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8 }}>{action}</span>}
      </div>
      {children}
    </section>
  );
}

function Stat({ id, nodes, label }: { id: KpiId; nodes: StoreNode[]; label?: string }) {
  const r = useMemo(() => readKpi(nodes, id), [nodes, id]);
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12.5, color: STYLE.textMuted, display: 'flex', gap: 6, alignItems: 'center' }}>
        <StatusMark status={r.status} size={7} />
        {label ?? r.meta.short}
      </div>
      <LensNumber target={{ kpi: id }} style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15 }}>
        <span className="pnum">{r.meta.agg === 'sum' ? fmtInt(r.raw) : r.value}</span>
      </LensNumber>
      <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>{r.delta}</div>
    </div>
  );
}

const sgn = (n: number, d = 1) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(d)}`;
const sub = (t: string) => <div style={{ fontSize: 12, color: STYLE.textMuted, marginBottom: 6 }}>{t}</div>;
const h3 = (t: string, mt = 0) => <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: `${mt}px 0 2px` }}>{t}</h3>;

/** The worst stores on a KPI, as rows that open the twin and name the manager. */
export function WorstStores({ slice, kpi, limit = 4 }: { slice: Slice; kpi: KpiId; limit?: number }) {
  const flyIn = useApp((s) => s.flyIn);
  const meta = KPI_META[kpi];
  const worst = useMemo(() => [...slice.view].filter((n) => !Number.isNaN(n.kpis[kpi])).sort((a, b) => severity(meta, b.kpis[kpi]) - severity(meta, a.kpis[kpi]) || (meta.better === 'high' ? a.kpis[kpi] - b.kpis[kpi] : b.kpis[kpi] - a.kpis[kpi])).slice(0, limit), [slice.view, kpi, meta, limit]);
  return (
    <ul>
      {worst.map((n) => (
        <li key={n.store.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 10, alignItems: 'center', padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>
          <button className="linkish" style={{ textAlign: 'left', fontSize: 13.5, textDecoration: 'none', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} onClick={() => flyIn(n.store.id, { zoneId: zoneForKpi(kpi) })} title="Open this store's twin here">
            {n.store.name} <span className="tnum" style={{ color: STYLE.textFaint }}>#{n.store.number}</span>
          </button>
          <span className="tnum" style={{ fontSize: 13.5, fontWeight: 600 }}>{formatKpi(meta, n.kpis[kpi])}</span>
          <PersonChip compact person={personFor(kpi === 'waitRx' || kpi === 'waitDrive' ? 'pharmacyManager' : 'storeManager', n.store)} context={{ storeId: n.store.id, zoneId: zoneForKpi(kpi), kpi, subject: `${meta.label} at ${n.store.name}`, body: `${meta.label} is ${formatKpi(meta, n.kpis[kpi])} at ${n.store.name} #${n.store.number} as of ${fmtHour(slice.hour)}. The ${meta.better === 'high' ? 'floor' : 'limit'} is ${formatKpi(meta, meta.warn)}.\n\nWhat is in the way?`, attach: 'live camera frame' }} />
        </li>
      ))}
    </ul>
  );
}

/* ---------- 1 · locked cases ---------- */

export function LockedSection({ slice }: { slice: Slice }) {
  const conv = aggregate(slice.view, 'lockedConv');
  const funnel = useMemo(() => lockedFunnel(26, Math.min(98, conv + 17), conv, Math.min(98, conv + 17 + (100 - conv - 17) * 0.45)), [conv]);
  const byArea = useMemo(
    () =>
      [...groupBy(slice.view, (n) => n.store.area).entries()].map(([k, list]) => {
        const v = aggregate(list, 'lockedResp');
        return { key: k, label: k, value: v, sub: `${fmtInt(list.length)} stores`, flagged: severity(KPI_META.lockedResp, v) > 0 };
      }),
    [slice.view],
  );
  return (
    <Card id="locked" title="Locked cases" priority="Approaches, dwell, basket, colleague response" span={7}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
            <Stat id="lockedResp" nodes={slice.view} label="Colleague response" />
            <Stat id="lockedConv" nodes={slice.view} label="Approach to basket" />
          </div>
          {h3('Of every 100 approaches')}
          <div style={{ marginTop: 6 }}>
            <Funnel stages={funnel} format={(n) => `${n.toFixed(0)} per store-hour`} />
          </div>
        </div>
        <div>
          {slice.scope.kind !== 'store' && byArea.length > 1 && (
            <>
              {h3('Response time by area type')}
              {sub('Seconds until a colleague arrives. The tick is the 75-second target.')}
              <RankedRows rows={byArea.sort((a, b) => b.value - a.value)} format={(n) => `${n.toFixed(0)} s`} target={75} labelWidth={96} mode="bar" />
            </>
          )}
          {h3('Longest waits right now', 14)}
          <WorstStores slice={slice} kpi="lockedResp" limit={slice.scope.kind === 'store' ? 1 : 4} />
        </div>
      </div>
    </Card>
  );
}

/* ---------- 2 · out-of-stocks and inventory ---------- */

export function StockSection({ slice }: { slice: Slice }) {
  const openReach = useApp((s) => s.openReach);
  const osa = aggregate(slice.view, 'osa');
  const gaps = useMemo(() => topGaps(slice.seed, slice.scenarios, slice.view.length, (100 - osa) / 100, 6), [slice.seed, slice.scenarios, slice.view.length, osa]);
  const mix = useMemo(() => {
    const m: Record<GapCause, number> = { backroom: 0, phantom: 0, supply: 0 };
    for (const g of topGaps(slice.seed, slice.scenarios, slice.view.length, (100 - osa) / 100, 40)) m[g.cause] += g.stores;
    return m;
  }, [slice.seed, slice.scenarios, slice.view.length, osa]);
  return (
    <Card id="stock" title="Out-of-stocks and inventory" priority="Regular aisles and end caps" span={5}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 14 }}>
        <Stat id="osa" nodes={slice.view} label="Aisles in stock" />
        <Stat id="endcapOsa" nodes={slice.view} label="End caps in stock" />
        <Stat id="oosFacings" nodes={slice.view} label="Empty facings" />
      </div>
      {h3('Why the shelf is empty')}
      {sub('Shelf cameras against system on-hand, for the gaps open now.')}
      <SegBar parts={[{ label: 'Stock in the backroom', value: mix.backroom, color: VIZ.ordinal[3] }, { label: 'System count is wrong', value: mix.phantom, color: VIZ.ordinal[1] }, { label: 'None in the building', value: mix.supply, color: VIZ.context }]} />
      {h3('SKUs out in the most stores', 16)}
      <table className="tnum" style={{ width: '100%', marginTop: 4 }}>
        <thead>
          <tr>
            <th style={{ ...th, ...left }}>SKU</th>
            <th style={th}>Stores out</th>
            <th style={th}>Hours</th>
          </tr>
        </thead>
        <tbody>
          {gaps.map((g) => (
            <tr key={g.sku}>
              <td style={{ ...td, ...left }}>
                <button className="linkish" style={{ textDecoration: 'none', textAlign: 'left', fontSize: 13.5 }} title={`${CAUSE_TEXT[g.cause]}. Tell the category manager.`} onClick={() => openReach({ person: personFor('categoryManager', null, { category: undefined }), context: { kpi: 'osa', subject: `${g.sku} is out in ${fmtInt(g.stores)} stores`, body: `${g.sku} (${g.category}) is out of stock in ${fmtInt(g.stores)} of ${fmtInt(slice.view.length)} stores across ${slice.scope.label}, for ${g.hours} hours on average. Most common cause: ${CAUSE_TEXT[g.cause].toLowerCase()}.\n\nCan we look at allocation today?`, attach: 'store list with shelf frames' } })}>
                  {g.sku}
                </button>
                <span style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>{g.category}</span>
              </td>
              <td style={td}>{fmtInt(g.stores)}</td>
              <td style={td}>{g.hours}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------- 3 · wait times ---------- */

const WAITS: KpiId[] = ['waitFront', 'waitSco', 'waitRx', 'waitDrive', 'waitPhoto'];

export function WaitSection({ slice }: { slice: Slice }) {
  const [pick, setPick] = useState<KpiId>('waitRx');
  const rows = useMemo(() => WAITS.map((k) => ({ k, r: readKpi(slice.view, k) })).filter((x) => !Number.isNaN(x.r.raw)), [slice.view]);
  const sel = rows.find((x) => x.k === pick) ?? rows[0];
  const trend = useMemo(() => (sel ? kpiTrend(sel.k, slice.view.map((n) => n.store), 30, slice.scenarios) : []), [sel, slice.view, slice.scenarios]);
  if (!sel) return null;
  return (
    <Card id="waits" title="Wait times" priority="Staffed checkout, self-checkout, pharmacy, drive-thru, photo" span={5}>
      {sub('Mean wait now across the stores that offer each. The tick is the promise.')}
      <MeterList
        labelWidth={128}
        rows={rows.map(({ k, r }) => ({ key: k, label: r.meta.short, sub: `${fmtInt(r.flagged)} of ${fmtInt(r.reporting)} stores over`, value: r.raw, text: r.value, target: r.meta.warn, max: r.meta.alert * 1.15, act: r.status === 'act', watch: r.status === 'watch', onClick: () => setPick(k) }))}
      />
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '14px 0 4px' }}>
        {h3(`${sel.r.meta.short}, last 30 days`)}
        <LensNumber target={{ kpi: sel.k }} style={{ fontSize: 12.5, marginLeft: 'auto', color: STYLE.textMuted }}>
          peers and owner
        </LensNumber>
      </div>
      <LineChart labels={trend.map((p) => p.label)} series={[{ key: sel.r.meta.short, values: trend.map((p) => p.value) }]} format={(n) => `${n.toFixed(1)}`} target={{ value: sel.r.meta.warn, label: `promise ${sel.r.meta.warn} min` }} height={150} area />
      {h3('Longest pharmacy lines right now', 12)}
      <WorstStores slice={slice} kpi={sel.k === 'waitDrive' ? 'waitDrive' : sel.k === 'waitFront' ? 'waitFront' : 'waitRx'} limit={3} />
    </Card>
  );
}

/* ---------- 4 · traffic ---------- */

export function TrafficSection({ slice }: { slice: Slice }) {
  const traffic = aggregate(slice.view, 'traffic');
  const tis = aggregate(slice.view, 'timeInStore');
  const grid = useMemo(() => trafficGrid(slice.seed, 62 * (traffic / 100), tis), [slice.seed, traffic, tis]);
  const order = [1, 2, 3, 4, 5, 6, 0];
  const dow = new Date().getDay();
  return (
    <Card id="traffic" title="Traffic and time in store" priority="By time of day and day of week" span={7}>
      <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: 24 }}>
        <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <Stat id="traffic" nodes={slice.view} />
          <Stat id="timeInStore" nodes={slice.view} />
          <div style={{ fontSize: 12.5, color: STYLE.textMuted, lineHeight: 1.4 }}>
            Busiest hour of the week: <span style={{ color: STYLE.text }}>{DOW_LABEL[grid.peak.dow]} {fmtHour(grid.peak.hour).replace(':00', '')}</span>, {grid.peak.value} entries per store.
          </div>
        </div>
        <div>
          {h3('Entries per store, by hour and day')}
          {sub('A typical week, from the last four. Today is marked with a dot.')}
          <Heatmap rows={order.map((d) => (d === dow ? `${DOW_LABEL[d]} ·` : DOW_LABEL[d]))} cols={HOURS.map((h) => fmtHour(h).replace(':00', '').replace('am', 'a').replace('pm', 'p'))} value={(r, c) => grid.cells[order[r]][c]} format={(n) => `${fmtInt(n)} an hour`} labelWidth={46} cellH={24} unitNote="entries per hour" />
          {h3('Minutes in store, by hour', 14)}
          <LineChart labels={HOURS.map((h) => fmtHour(h).replace(':00', ''))} series={[{ key: 'Minutes in store', values: grid.timeInStore }]} format={(n) => `${n.toFixed(0)} min`} height={120} xEvery={3} area />
        </div>
      </div>
    </Card>
  );
}

/* ---------- 5 · signage ---------- */

export function SignageSection({ slice }: { slice: Slice }) {
  const openReach = useApp((s) => s.openReach);
  const overall = aggregate(slice.view, 'signage');
  const types = useMemo(() => signageByType(slice.seed, overall, slice.view.length), [slice.seed, overall, slice.view.length]);
  const issues = useMemo(() => topSignIssues(slice.seed, slice.view.length, (100 - overall) / 100, 5), [slice.seed, slice.view.length, overall]);
  return (
    <Card id="signage" title="Signage compliance" priority="Down to the SKU" span={5}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
        <Stat id="signage" nodes={slice.view} label="Tags and signs right" />
        <div style={{ fontSize: 12.5, color: STYLE.textMuted, lineHeight: 1.4, alignSelf: 'end' }}>Shelf cameras read every tag against the price and promo file each hour.</div>
      </div>
      {h3('By kind of sign')}
      {sub('Share that match the file. The tick is the 98% target.')}
      <MeterList labelWidth={150} rows={types.map((t) => ({ key: t.type, label: t.type, sub: `${fmtInt(t.exceptions)} to fix`, value: t.compliance - 85, text: `${t.compliance.toFixed(1)}%`, target: 13, max: 15, act: t.compliance < 94, watch: t.compliance < 96 }))} />
      {h3('SKUs wrong in the most stores', 14)}
      <table className="tnum" style={{ width: '100%', marginTop: 4 }}>
        <tbody>
          {issues.map((g) => (
            <tr key={g.sku}>
              <td style={{ ...td, ...left }}>
                <button className="linkish" style={{ textDecoration: 'none', textAlign: 'left', fontSize: 13.5 }} onClick={() => openReach({ person: personFor('merchLead'), context: { kpi: 'signage', subject: `${g.issue}: ${g.sku}`, body: `${g.sku} (${g.category}): ${g.issue.toLowerCase()} in ${fmtInt(g.stores)} stores across ${slice.scope.label}. Can the tag batch be re-released?`, attach: 'store list with shelf frames' } })}>
                  {g.sku}
                </button>
                <span style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>{g.issue}</span>
              </td>
              <td style={td}>{fmtInt(g.stores)} stores</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------- 6 · category engagement ---------- */

export function EngagementSection({ slice }: { slice: Slice }) {
  const conv = aggregate(slice.view, 'catConv');
  const lockedResp = aggregate(slice.view, 'lockedResp');
  const rows = useMemo(() => categoryEngagement(slice.seed, slice.scenarios, conv, 118 * (aggregate(slice.view, 'traffic') / 100), Math.max(0, (lockedResp - 60) / 120)).sort((a, b) => b.approaches - a.approaches), [slice.seed, slice.scenarios, slice.view, conv, lockedResp]);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 10);
  const maxA = Math.max(...rows.map((r) => r.approaches));
  return (
    <Card id="engagement" title="Category engagement" priority="Approaches, dwell, basket — by category, end caps and seasonal" span={7} action={<button className="btn ghost sm" onClick={() => setAll((v) => !v)}>{all ? 'Show top 10' : `Show all ${rows.length}`}</button>}>
      <div style={{ display: 'flex', gap: 24, marginBottom: 10, alignItems: 'end' }}>
        <Stat id="catConv" nodes={slice.view} label="Approach to basket, all categories" />
        <div style={{ fontSize: 12.5, color: STYLE.textMuted, lineHeight: 1.4, maxWidth: 360 }}>Overhead tracking counts who stopped at a shelf, how long they stayed and whether the item left in a basket.</div>
      </div>
      <table className="tnum" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={{ ...th, ...left }}>Category</th>
            <th style={{ ...th, textAlign: 'left' }}>Approaches per store-hour</th>
            <th style={th}>Dwell</th>
            <th style={th}>To basket</th>
            <th style={th}>vs. 4 wks</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td style={{ ...td, ...left, fontWeight: r.kind === 'category' ? 400 : 600 }}>
                {r.name}
                {r.locked && <span style={{ fontSize: 12, color: STYLE.textMuted, fontWeight: 400 }}> · part locked</span>}
              </td>
              <td style={{ ...td, textAlign: 'left', width: '34%' }} title={`${r.approaches} approaches per store-hour`}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ flex: 1, height: 8, position: 'relative' }}>
                    <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${(r.approaches / maxA) * 100}%`, background: VIZ.series1, borderRadius: '0 4px 4px 0' }} />
                  </span>
                  <span style={{ width: 34, textAlign: 'right' }}>{r.approaches.toFixed(1)}</span>
                </span>
              </td>
              <td style={td}>{r.dwell} s</td>
              <td style={{ ...td, fontWeight: 600 }}>{r.conversion.toFixed(1)}%</td>
              <td style={{ ...td, color: STYLE.textMuted }}>
                {r.trend >= 0 ? '▲' : '▼'} {Math.abs(r.trend).toFixed(1)} pts
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------- 7 · resets ---------- */

export function ResetsSection({ slice }: { slice: Slice }) {
  const setPage = useApp((s) => s.setPage);
  const setReset = useApp((s) => s.setReset);
  const rolls = useMemo(() => RESETS.slice(0, 4).map((p) => resetRollup(p, slice.view, 0)), [slice.view]);
  return (
    <Card id="resets" title="Assortment resets" priority="Monitored against the set of record" span={4} action={<button className="btn ghost sm" onClick={() => setPage('resets')}>All resets</button>}>
      <ul>
        {rolls.filter((r) => r.inScope > 0).map((r, i) => (
          <li key={r.program.id} style={{ padding: '10px 0', borderTop: i ? `1px solid ${STYLE.rule}` : 'none' }}>
            <button onClick={() => { setReset(r.program.id); setPage('resets'); }} style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: 'none', padding: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.program.name}</span>
                <span className="tnum" style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 600 }}>{r.completion.toFixed(0)}%</span>
              </div>
              <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, margin: '1px 0 6px', display: 'flex', gap: 6, alignItems: 'center' }}>
                {r.program.daysLeft < 0 ? <StatusMark status="act" size={7} /> : null}
                {r.program.daysLeft < 0 ? `Was due ${r.program.due}` : `Due ${r.program.due}`} · {fmtInt(r.behind)} of {fmtInt(r.inScope)} behind
              </div>
              <SegBar legend={false} parts={[{ label: 'Verified', value: r.verified, color: VIZ.ordinal[4] }, { label: 'Done, awaiting check', value: r.awaiting, color: VIZ.ordinal[2] }, { label: 'In progress', value: r.inProgress, color: VIZ.ordinal[0] }, { label: 'Not started', value: r.notStarted, color: VIZ.contextSoft }]} />
            </button>
          </li>
        ))}
      </ul>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: 12, color: STYLE.textMuted, marginTop: 6 }}>
        {[['Verified by camera', VIZ.ordinal[4]], ['Done, awaiting check', VIZ.ordinal[2]], ['In progress', VIZ.ordinal[0]], ['Not started', VIZ.contextSoft]].map(([l, c]) => (
          <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: c }} />
            {l}
          </span>
        ))}
      </div>
    </Card>
  );
}

/* ---------- 10 · store conditions ---------- */

export function ConditionsSection({ slice }: { slice: Slice }) {
  const clean = aggregate(slice.view, 'clean');
  const n = slice.view.length;
  const per = Math.max(0, (92.5 - clean) / 6 + 1.1);
  const data = [
    { label: 'Spills', value: Math.round(n * per * 0.16 * (slice.scenarios.includes('winterStorm') ? 2.2 : 1)) },
    { label: 'Trash', value: Math.round(n * per * 0.3 * (slice.scenarios.includes('festival') ? 1.6 : 1)) },
    { label: 'Sections', value: Math.round(n * per * 0.44) },
    { label: 'Blocked', value: Math.round(n * per * 0.1) },
  ];
  return (
    <Card id="conditions" title="Store conditions" priority="Alerts for spills, trash, disorganized areas" span={4}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Stat id="clean" nodes={slice.view} label="Condition score" />
        <div>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>Open alerts</div>
          <div className="pnum" style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15 }}>{fmtInt(data.reduce((a, d) => a + d.value, 0))}</div>
          <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 2 }}>median {(6 + per * 2.4).toFixed(0)} min to clear</div>
        </div>
      </div>
      {h3('Open now, by kind', 14)}
      <Columns data={data} format={(v) => fmtInt(v)} height={118} />
      {h3('Lowest scores', 8)}
      <WorstStores slice={slice} kpi="clean" limit={3} />
    </Card>
  );
}

/* ---------- 11 · test versus control ---------- */

export function TestsSection() {
  const setPage = useApp((s) => s.setPage);
  const setExperiment = useApp((s) => s.setExperiment);
  return (
    <Card id="tests" title="Test versus control" priority="Read on the same measures" span={4} action={<button className="btn ghost sm" onClick={() => setPage('experiments')}>All tests</button>}>
      <ul>
        {EXPERIMENTS.map((e, i) => {
          const r = experimentRead(e);
          const meta = KPI_META[e.kpi];
          const unit = meta.unit === '%' ? ' pts' : ` ${meta.unit}`;
          return (
            <li key={e.id} style={{ padding: '10px 0', borderTop: i ? `1px solid ${STYLE.rule}` : 'none' }}>
              <button onClick={() => { setExperiment(e.id); setPage('experiments'); }} style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: 'none', padding: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{e.name}</div>
                <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 1 }}>
                  {meta.short} · {e.testN} test vs. {e.controlN} control · day {e.dayNow} of {e.days}
                </div>
                <div className="tnum" style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                  <span style={{ fontSize: 18, fontWeight: 600 }}>
                    {sgn(r.lift)}
                    {unit}
                  </span>
                  <span style={{ fontSize: 12.5, color: STYLE.textMuted }}>
                    likely {sgn(r.lo)} to {sgn(r.hi)}
                  </span>
                  <span style={{ marginLeft: 'auto', fontSize: 12.5, fontWeight: r.significant ? 600 : 400, color: r.significant ? STYLE.text : STYLE.textMuted }}>{r.verdict}</span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/* ---------- 9 · by store type ---------- */

export function StoreTypesSection({ slice }: { slice: Slice }) {
  const setFilters = useApp((s) => s.setFilters);
  const say = useApp((s) => s.say);
  const kpis: KpiId[] = ['lockedResp', 'osa', 'waitRx', 'timeInStore', 'clean'];
  const groups = useMemo(() => {
    const out: { key: string; label: string; list: StoreNode[]; filter: StoreFilters }[] = [];
    for (const a of AREAS) out.push({ key: a, label: a, list: slice.view.filter((n) => n.store.area === a), filter: { area: [a], layout: [], features: {} } });
    out.push({ key: 'ns', label: 'N/S aisles', list: slice.view.filter((n) => n.store.layout === 'N/S'), filter: { area: [], layout: ['N/S'], features: {} } });
    out.push({ key: 'drive', label: 'Drive aisle', list: slice.view.filter((n) => n.store.layout === 'Drive aisle'), filter: { area: [], layout: ['Drive aisle'], features: {} } });
    for (const f of FEATURES) out.push({ key: f.key, label: f.short, list: slice.view.filter((n) => n.store.features[f.key]), filter: { area: [], layout: [], features: { [f.key]: true } } });
    return out.filter((g) => g.list.length > 0);
  }, [slice.view]);
  const all = kpis.map((k) => aggregate(slice.view, k));
  const cell = (k: KpiId, v: number, base: number) => {
    const meta = KPI_META[k];
    if (Number.isNaN(v)) return <span style={{ color: STYLE.textFaint }}>—</span>;
    const worse = meta.better === 'high' ? v < base : v > base;
    const gap = Math.abs(v - base) / (Math.abs(meta.alert - meta.warn) || 1);
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
        {worse && gap > 0.12 && <span title="Worse than the selection overall" style={{ width: 7, height: 7, borderRadius: 2, background: gap > 0.35 ? ACCENT : 'transparent', border: `1.5px solid ${ACCENT}` }} />}
        {formatKpi(meta, v)}
      </span>
    );
  };
  return (
    <Card id="types" title="By kind of store" priority="The estate filters, side by side" span={7}>
      {sub('Each row is one filter. A red mark is worse than the selection overall. Select a row to filter the whole tool to it.')}
      <table className="tnum" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={{ ...th, ...left }}>Stores</th>
            <th style={th}>Count</th>
            {kpis.map((k) => (
              <th key={k} style={th}>{KPI_META[k].short}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ ...td, ...left, fontWeight: 600 }}>This selection</td>
            <td style={td}>{fmtInt(slice.view.length)}</td>
            {kpis.map((k, i) => (
              <td key={k} style={{ ...td, fontWeight: 600 }}>{formatKpi(KPI_META[k], all[i])}</td>
            ))}
          </tr>
          {groups.map((g) => (
            <tr key={g.key} onClick={() => { setFilters(g.filter); say(`Filtered to ${g.label}`); }} style={{ cursor: 'pointer' }} title={`Filter the tool to ${g.label}`}>
              <td style={{ ...td, ...left }}>{g.label}</td>
              <td style={td}>{fmtInt(g.list.length)}</td>
              {kpis.map((k, i) => (
                <td key={k} style={td}>{cell(k, aggregate(g.list, k), all[i])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------- 8 · around the stores ---------- */

export function AroundSection({ slice }: { slice: Slice }) {
  const scenarios = useApp((s) => s.scenarios);
  const toggle = useApp((s) => s.toggleScenario);
  const flu = useMemo(() => fluByRegion(scenarios.includes('fluSurge')), [scenarios]);
  const events = EVENTS.filter((e) => slice.scope.kind === 'estate' || slice.view.some((n) => n.store.market === e.market)).slice(0, 4);
  return (
    <Card id="around" title="Around the stores" priority="Events, cold and flu, storm and weather" span={5}>
      {h3('Signals')}
      {sub('Switch one on to see what it does to every number on this page.')}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {SCENARIOS.map((s) => (
          <button key={s.id} className={`chip signal ${scenarios.includes(s.id) ? 'on' : ''}`} aria-pressed={scenarios.includes(s.id)} onClick={() => toggle(s.id)} title={`${s.brief}\nSource: ${s.source}`}>
            {s.short ?? s.label}
          </button>
        ))}
      </div>
      {h3('Cold and flu activity by region')}
      {sub('1 minimal to 5 very high, weighted by stores.')}
      <RankedRows rows={flu.map((f) => ({ key: f.region, label: f.region, value: f.level, sub: `${FLU_LEVELS[Math.max(0, Math.round(f.level) - 1)]} · ${f.high} of ${f.markets} markets high`, flagged: f.level >= 3.5 }))} format={(n) => n.toFixed(1)} labelWidth={150} mode="bar" />
      {h3('Events near stores this week', 14)}
      <ul>
        {events.map((e) => (
          <li key={e.id} style={{ display: 'flex', gap: 9, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>
            <Icon name="pin" size={15} color={STYLE.textMuted} style={{ marginTop: 2 }} />
            <span style={{ fontSize: 13.5 }}>
              {e.market}: {e.name}
              <span className="tnum" style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>
                {e.when} · about {fmtInt(e.crowd)} people · {e.stores} stores in walking distance
              </span>
            </span>
          </li>
        ))}
        {events.length === 0 && <li style={{ fontSize: 13, color: STYLE.textMuted }}>No listed events near these stores this week.</li>}
      </ul>
    </Card>
  );
}

export { ownerOfArea };
