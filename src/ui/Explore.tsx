import { useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../state/store';
import { STYLE, ACCENT, VIZ } from '../style/tokens';
import { KPI_IDS, KPI_META, formatKpi, severity, type KpiId, type KpiMeta, type StoreNode } from '../data/rollup';
import { exploreRows, groupSeries, windowRead, dayLabels, DIM_LABEL, DELTA_LABEL, WINDOW_LABEL, TREND_DAYS, type Dimension, type ExploreRow, type Window } from '../data/dataset';
import { describeFilters, matchesFilters, filterCount, type StoreFilters } from '../data/stores';
import { can, type Scope } from '../data/roles';
import { zoneForKpi } from '../data/links';
import { Icon, Segmented, useDismiss, useWidth, fmtInt } from './kit';
import { Heatmap, LineChart, Legend, Empty } from './viz';
import { ownerOfArea } from './Reach';

/**
 * The one customisable chart. A measure, split by a dimension, read four
 * ways (compare, trend, heatmap, table) over a period. It always shows the
 * selection against something: the target, the period before, and the rest
 * of the estate. Rows drill down; store rows open the twin.
 *
 * The page's filters decide which stores are in; this card decides how to
 * look at them. A typed question only presets these same controls.
 */

export type ExploreView = 'compare' | 'trend' | 'heatmap' | 'table';
export interface Crumb {
  dim: 'region' | 'market' | 'district';
  key: string;
}
export interface ExplorePreset {
  metric: KpiId;
  split?: Dimension;
  view?: ExploreView;
  period?: Window;
  /** Best first instead of furthest off first. */
  best?: boolean;
  limit?: number;
  focus?: Crumb[];
  /** The question that produced this preset, shown as the title. */
  question?: string;
  note?: string;
}

const SPLITS: Dimension[] = ['region', 'market', 'district', 'area', 'layout', 'store'];
const NEXT: Partial<Record<Dimension, Dimension>> = { region: 'market', market: 'district', district: 'store' };
const PLURAL: Record<Dimension, string> = { region: 'regions', market: 'markets', district: 'districts', area: 'area types', layout: 'layouts', store: 'stores', day: 'days' };
const VIEWS: { id: ExploreView; label: string }[] = [
  { id: 'compare', label: 'Compare' },
  { id: 'trend', label: 'Trend' },
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'table', label: 'Table' },
];

export const defaultSplit = (scope: Scope, focus: Crumb[] = []): Dimension => {
  const last = focus[focus.length - 1];
  if (last) return NEXT[last.dim] ?? 'store';
  return scope.kind === 'estate' ? 'region' : scope.kind === 'region' ? 'market' : 'store';
};

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => (typeof c === 'string' && /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

/** A signed change in the measure's own unit: "+0.4 min", "−1.2 pts". */
function fmtChange(meta: KpiMeta, d: number) {
  if (Number.isNaN(d)) return '—';
  const dec = meta.unit === 's' || meta.unit === 'n' ? 0 : 1;
  const unit = meta.unit === '%' ? ' pts' : meta.unit === 'n' ? '' : ` ${meta.unit}`;
  const n = Math.abs(d).toFixed(dec);
  return `${Number(n) === 0 ? '' : d > 0 ? '+' : '−'}${n}${unit}`;
}
/** Is this change small enough to call flat? */
const isFlat = (meta: KpiMeta, d: number) => Number.isNaN(d) || Math.abs(d) < Math.abs(meta.alert - meta.warn) * 0.03;
const betterWord = (meta: KpiMeta, d: number) => (isFlat(meta, d) ? 'level' : (d > 0) === (meta.better === 'high') ? 'better' : 'worse');

/* ---------- small controls ---------- */

function Menu<T extends string>({ label, value, groups, onPick, width = 250 }: { label: string; value: T; groups: { title?: string; items: { id: T; label: string }[] }[]; onPick: (v: T) => void; width?: number }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const current = groups.flatMap((g) => g.items).find((i) => i.id === value);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn sm" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ height: 30, gap: 6 }}>
        <span style={{ color: STYLE.textMuted }}>{label}</span>
        <span style={{ fontWeight: 600 }}>{current?.label ?? '—'}</span>
        <Icon name="chevron" size={12} color={STYLE.textMuted} />
      </button>
      {open && (
        <div className="float rise scroll" role="listbox" aria-label={label} style={{ position: 'absolute', left: 0, top: 34, width, maxHeight: 340, overflowY: 'auto', padding: 6, zIndex: 60 }}>
          {groups.map((g, gi) => (
            <div key={g.title ?? gi}>
              {g.title && <div style={{ fontSize: 11.5, color: STYLE.textFaint, padding: gi ? '8px 8px 3px' : '3px 8px' }}>{g.title}</div>}
              {g.items.map((i) => (
                <button
                  key={i.id}
                  role="option"
                  aria-selected={i.id === value}
                  onClick={() => {
                    onPick(i.id);
                    setOpen(false);
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', border: 'none', background: i.id === value ? STYLE.plane : 'transparent', borderRadius: 7, padding: '6px 8px', fontSize: 13.5, fontWeight: i.id === value ? 600 : 400 }}
                >
                  <span style={{ width: 14, display: 'inline-flex' }}>{i.id === value && <Icon name="check" size={13} />}</span>
                  {i.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A 30-day run. Every row shares one scale per pixel, so a steeper line really did move more. */
function RowSpark({ values, span, width = 76, height = 22 }: { values: number[]; span: number; width?: number; height?: number }) {
  const vals = values.filter((v) => !Number.isNaN(v));
  if (vals.length < 2) return <svg width={width} height={height} />;
  const mid = (Math.min(...vals) + Math.max(...vals)) / 2;
  const X = (i: number) => 2 + (i / (values.length - 1)) * (width - 7);
  const Y = (v: number) => height / 2 - ((v - mid) / (span || 1)) * (height - 8);
  let d = '';
  values.forEach((v, i) => {
    if (!Number.isNaN(v)) d += `${d ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
  });
  const last = values.length - 1;
  return (
    <svg width={width} height={height} style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      <path d={d} fill="none" stroke={VIZ.context} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={X(last)} cy={Y(values[last])} r={2.75} fill={STYLE.text} />
    </svg>
  );
}

function Fact({ value, caption, flag }: { value: ReactNode; caption: ReactNode; flag?: boolean }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div className="pnum" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2, display: 'flex', alignItems: 'center', gap: 7 }}>
        {flag && <span title="Past the threshold" style={{ width: 8, height: 8, borderRadius: 2, background: ACCENT, flex: 'none' }} />}
        {value}
      </div>
      <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 2, lineHeight: 1.35 }}>{caption}</div>
    </div>
  );
}

/* ---------- compare rows ---------- */

interface ShownRow extends ExploreRow {
  mine?: boolean;
  pinned?: boolean;
  rank?: string;
}

function CompareRows({ rows, meta, target, bench, benchLabel, deltaLabel, onRow, rowHint, narrow }: { rows: ShownRow[]; meta: KpiMeta; target: number; bench?: number; benchLabel?: string; deltaLabel: string; onRow?: (r: ShownRow) => void; rowHint?: string; narrow: boolean }) {
  const [hover, setHover] = useState<string | null>(null);
  const fmt = (n: number) => formatKpi(meta, n);
  const vals = rows.map((r) => r.value).filter((v) => !Number.isNaN(v));
  const ref = [target, ...(bench !== undefined && !Number.isNaN(bench) ? [bench] : [])];
  const min = Math.min(...vals, ...ref);
  const max = Math.max(...vals, ...ref);
  // Bars from zero when the values spread out; dots on a zoomed scale when they sit close together.
  const dot = min / (max || 1) > 0.62;
  const range = max - min || Math.abs(max) || 1;
  const lo = dot ? min - range * 0.2 : 0;
  const hi = dot ? max + range * 0.14 : max * 1.04;
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo || 1)) * 100))}%`;
  // One scale per pixel for the groups being compared; the reader's own small selection keeps its own.
  const rangeOf = (r: ShownRow) => {
    const v = r.spark.filter((x) => !Number.isNaN(x));
    return v.length ? Math.max(...v) - Math.min(...v) : 0;
  };
  const span = Math.max(...rows.filter((r) => !r.pinned).map(rangeOf), 1e-9);
  const cols = narrow ? 'minmax(110px, 150px) minmax(60px, 1fr) 68px 70px' : 'minmax(120px, 190px) minmax(80px, 1fr) 70px 74px 78px';
  const head: React.CSSProperties = { fontSize: 11.5, color: STYLE.textFaint, textAlign: 'right', whiteSpace: 'nowrap' };
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 12, padding: '0 8px 5px', borderBottom: `1px solid ${STYLE.rule}` }}>
        <span />
        <span />
        <span style={head}>Value</span>
        <span style={head} title={`Change ${deltaLabel}`}>Change</span>
        {!narrow && <span style={head}>30 days</span>}
      </div>
      <div role="list">
        {rows.map((r) => {
          const on = hover === r.key;
          const clickable = !!onRow && !r.pinned;
          const Tag = clickable ? 'button' : 'div';
          const flagged = severity(meta, r.value) > 0;
          const strong = r.mine || r.pinned;
          const w = betterWord(meta, r.delta);
          return (
            <Tag
              key={r.key}
              role="listitem"
              onClick={clickable ? () => onRow!(r) : undefined}
              onMouseEnter={() => setHover(r.key)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(r.key)}
              onBlur={() => setHover(null)}
              title={`${r.label}: ${fmt(r.value)}${flagged ? ', past the threshold' : ''}. ${fmtChange(meta, r.delta)} ${deltaLabel}${w === 'level' ? '' : ` (${w})`}. ${fmtInt(r.stores)} ${r.stores === 1 ? 'store' : 'stores'}${r.over ? `, ${fmtInt(r.over)} past the threshold now` : ''}.${clickable && rowHint ? ` ${rowHint}` : ''}`}
              style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 12, alignItems: 'center', width: '100%', textAlign: 'left', border: 'none', borderBottom: `1px solid ${STYLE.rule}`, background: on && clickable ? STYLE.plane : r.pinned ? STYLE.plane : 'transparent', padding: '7px 8px', borderRadius: 0, cursor: clickable ? 'pointer' : 'default' }}
            >
              <span style={{ display: 'flex', alignItems: 'flex-start', gap: 7, minWidth: 0 }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: flagged ? ACCENT : 'transparent', flex: 'none', marginTop: 6 }} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13.5, fontWeight: strong ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
                  <span className="tnum" style={{ display: 'block', fontSize: 11.5, color: STYLE.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[r.sub ?? `${fmtInt(r.stores)} ${r.stores === 1 ? 'store' : 'stores'}`, r.rank].filter(Boolean).join(' · ')}</span>
                </span>
              </span>
              <span style={{ position: 'relative', height: 18, display: 'block' }}>
                {dot ? <span style={{ position: 'absolute', left: 0, right: 0, top: 8.5, height: 1, background: VIZ.grid }} /> : <span style={{ position: 'absolute', left: 0, top: 4, height: 10, width: pct(r.value), background: strong ? STYLE.text : VIZ.series1, borderRadius: '0 4px 4px 0' }} />}
                {bench !== undefined && !Number.isNaN(bench) && <span title={`${benchLabel}: ${fmt(bench)}`} style={{ position: 'absolute', left: pct(bench), top: 1, width: 0, height: 16, borderLeft: `2px dotted ${VIZ.context}` }} />}
                <span title={`Target ${fmt(target)}`} style={{ position: 'absolute', left: pct(target), top: 1, width: 1, height: 16, background: STYLE.text }} />
                {dot && <span style={{ position: 'absolute', left: pct(r.value), top: 4, width: 10, height: 10, marginLeft: -5, borderRadius: '50%', background: strong ? STYLE.text : VIZ.series1, boxShadow: `0 0 0 2px ${r.pinned || (on && clickable) ? STYLE.plane : STYLE.surface}` }} />}
              </span>
              <span className="tnum" style={{ fontSize: 13.5, textAlign: 'right', fontWeight: 600 }}>{fmt(r.value)}</span>
              <span className="tnum" style={{ fontSize: 12.5, textAlign: 'right', color: STYLE.textMuted, whiteSpace: 'nowrap' }}>{fmtChange(meta, r.delta)}</span>
              {!narrow && (
                <span style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <RowSpark values={r.spark} span={r.pinned ? Math.max(rangeOf(r), 1e-9) : span} />
                </span>
              )}
            </Tag>
          );
        })}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 12, color: STYLE.textMuted, marginTop: 8, paddingLeft: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 1, height: 12, background: STYLE.text }} />
          target {fmt(target)}
        </span>
        {bench !== undefined && !Number.isNaN(bench) && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 0, height: 12, borderLeft: `2px dotted ${VIZ.context}` }} />
            {benchLabel} {fmt(bench)}
          </span>
        )}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 7, height: 7, borderRadius: 2, background: ACCENT }} />
          past the {fmt(meta.warn)} {meta.better === 'low' ? 'limit' : 'floor'}
        </span>
        <span>Change is {deltaLabel}.</span>
      </div>
    </div>
  );
}

/* ---------- the card ---------- */

export function Explore({ preset, topicMeasures, nodes, base, scope, filters, placeLabel, onReset }: { preset: ExplorePreset; topicMeasures: KpiId[]; nodes: StoreNode[]; base: StoreNode[]; scope: Scope; filters: StoreFilters; placeLabel: string; onReset?: () => void }) {
  const scenarios = useApp((s) => s.scenarios);
  const flyIn = useApp((s) => s.flyIn);
  const openReach = useApp((s) => s.openReach);
  const setFilters = useApp((s) => s.setFilters);
  const say = useApp((s) => s.say);
  const roleId = useApp((s) => s.role);
  const [box, width] = useWidth<HTMLDivElement>(900);

  const [metric, setMetric] = useState<KpiId>(preset.metric);
  const [focus, setFocus] = useState<Crumb[]>(preset.focus ?? []);
  const [split, setSplit] = useState<Dimension>(preset.split && preset.split !== 'day' ? preset.split : defaultSplit(scope, preset.focus));
  const [view, setView] = useState<ExploreView>(preset.view ?? 'compare');
  const [period, setPeriod] = useState<Window>(preset.period ?? 'today');
  const [best, setBest] = useState(!!preset.best);
  const [all, setAll] = useState(false);
  const [pick, setPick] = useState<string | null>(null);

  const meta = KPI_META[metric];
  const fmt = (n: number) => formatKpi(meta, n);
  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.store.id, n])), [nodes]);
  const reports = (id: string) => !Number.isNaN(nodesById.get(id)?.kpis[metric] ?? NaN);

  // Who is in: the page's stores, narrowed by any drill-down.
  const selection = useMemo(() => base.filter((n) => focus.every((c) => n.store[c.dim] === c.key)).map((n) => n.store), [base, focus]);
  const single = selection.length === 1;
  // Who they are read against: a store's own district, or every store of the same kind.
  const context = useMemo(() => {
    if (single) return nodes.filter((n) => n.store.district === selection[0].district).map((n) => n.store);
    return (filterCount(filters) ? nodes.filter((n) => matchesFilters(n.store, filters)) : nodes).map((n) => n.store);
  }, [single, selection, nodes, filters]);
  const hasContext = context.length > selection.length;
  const kind = filterCount(filters) ? describeFilters(filters) : '';
  const contextLabel = single ? selection[0].district : kind ? `all ${kind} stores` : 'all stores';
  const contextShort = single ? 'District' : kind ? 'All matching' : 'All stores';
  const selectionLabel = single ? selection[0].name : focus.length ? focus[focus.length - 1].key : placeLabel;

  // Trend and heatmap need days to draw.
  const span: Window = (view === 'trend' || view === 'heatmap') && period === 'today' ? '30d' : period;
  const days = span === '7d' ? 7 : TREND_DAYS;

  const [selSeries, ctxSeries] = useMemo(() => groupSeries(metric, [selection, hasContext ? context : []], TREND_DAYS, scenarios, nodesById), [metric, selection, context, hasContext, scenarios, nodesById]);
  const head = windowRead(selSeries, span);
  const ctx = windowRead(ctxSeries, span);
  const reporting = useMemo(() => selection.filter((s) => reports(s.id)), [selection, nodesById, metric]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = reporting.filter((s) => severity(meta, nodesById.get(s.id)!.kpis[metric]) > 0).length;

  const eff: Dimension = single ? 'store' : split;
  const computed = useMemo(() => {
    const own = exploreRows(metric, selection, eff, span, scenarios, nodesById);
    // The split cannot separate this selection: read it against the wider estate instead.
    const widened = own.length <= 1 && hasContext && (single || eff !== 'store');
    const raw: ShownRow[] = widened ? exploreRows(metric, context, eff, span, scenarios, nodesById) : own;
    const dir = (meta.better === 'high') !== best ? 1 : -1; // furthest off first unless asked for best first
    raw.sort((a, b) => dir * (a.value - b.value));
    const mineKey = widened ? own[0]?.key : undefined;
    raw.forEach((r, i) => {
      if (r.key === mineKey) {
        r.mine = true;
        r.rank = `#${i + 1} of ${raw.length}`;
      }
    });
    const mine = raw.find((r) => r.mine);
    const pinned: ShownRow | null = widened && !single && own[0] && mine && own[0].stores < mine.stores ? { ...own[0], key: '__selection', label: selectionLabel, sub: `${fmtInt(own[0].stores)} ${own[0].stores === 1 ? 'store' : 'stores'} · your selection`, pinned: true } : null;
    return { own, raw, widened, pinned, mine };
  }, [metric, selection, context, eff, span, scenarios, nodesById, hasContext, single, best, meta, selectionLabel]);
  const { raw, widened, pinned, mine } = computed;

  const cap = all ? 60 : Math.min(preset.limit ?? 10, 14);
  const shown = useMemo(() => {
    const top = raw.slice(0, cap);
    if (mine && !top.includes(mine)) top.splice(top.length - 1, 1, mine);
    return top;
  }, [raw, cap, mine]);
  // Small selections also list their stores, so the answer never ends at one aggregate.
  const storeRows = useMemo(() => (eff !== 'store' && !single && reporting.length > 0 && reporting.length <= 8 ? exploreRows(metric, reporting, 'store', span, scenarios, nodesById).sort((a, b) => ((meta.better === 'high') !== best ? 1 : -1) * (a.value - b.value)) : []), [eff, single, reporting, metric, span, scenarios, nodesById, meta, best]);

  /* --- what a click on a row does --- */
  const canDrill = !widened && (eff === 'region' || eff === 'market' || eff === 'district' || eff === 'area' || eff === 'layout');
  const onRow = (r: ShownRow) => {
    if (r.storeId) return flyIn(r.storeId, { zoneId: zoneForKpi(metric) });
    if (!canDrill) return;
    setAll(false);
    setPick(null);
    if (eff === 'area') {
      setFilters({ ...filters, area: [r.key as StoreFilters['area'][number]] });
      setSplit(defaultSplit(scope, focus));
    } else if (eff === 'layout') {
      setFilters({ ...filters, layout: [r.key === 'N/S aisles' ? 'N/S' : 'Drive aisle'] });
      setSplit(defaultSplit(scope, focus));
    } else {
      setFocus([...focus, { dim: eff as Crumb['dim'], key: r.key }]);
      setSplit(NEXT[eff] ?? 'store');
    }
  };
  const rowHint = eff === 'store' ? 'Click to open the store.' : canDrill ? (eff === 'area' || eff === 'layout' ? 'Click to filter to it.' : `Click to see its ${PLURAL[NEXT[eff] ?? 'store']}.`) : undefined;
  const rowClick = eff === 'store' || canDrill ? onRow : undefined;

  /* --- words --- */
  const title = preset.question && metric === preset.metric ? preset.question : meta.label;
  const where = [selectionLabel, kind].filter(Boolean).join(' · ');
  const sub = single ? `${selection[0].name} #${selection[0].number} · against ${contextLabel}` : `${fmtInt(reporting.length)} ${reporting.length === 1 ? 'store' : 'stores'}${reporting.length < selection.length ? ` of ${fmtInt(selection.length)} offer it` : ''} · ${where}`;
  const gap = head.value - ctx.value;
  let read = '';
  if (!reporting.length) read = '';
  else if (widened && hasContext) {
    read = `${selectionLabel} runs ${fmt(head.value)}, ${isFlat(meta, gap) ? 'level with' : `${fmtChange(meta, gap).replace(/^[+−]/, '')} ${betterWord(meta, gap)} than`} ${contextLabel} at ${fmt(ctx.value)}.`;
    const order = best ? 'best first' : 'furthest off first';
    if (mine && !single && raw.length > 1) read += ` ${mine.label} ranks ${mine.rank!.slice(1)} ${PLURAL[eff]}, ${order}.`;
    if (single && mine) read += ` It ranks ${mine.rank!.slice(1)} stores in the district, ${order}.`;
  } else if (raw.length > 1) {
    const first = raw[0];
    const lastRow = raw[raw.length - 1];
    const past = raw.filter((r) => severity(meta, r.value) > 0).length;
    read = `${first.label} is ${best ? 'best' : 'furthest off'} at ${fmt(first.value)}; ${lastRow.label} is ${best ? 'furthest off' : 'best'} at ${fmt(lastRow.value)}. ${past ? `${past} of ${raw.length} ${PLURAL[eff]} ${past === 1 ? 'is' : 'are'} past the ${fmt(meta.warn)} ${meta.better === 'low' ? 'limit' : 'floor'}.` : `No ${PLURAL[eff].replace(/s$/, '')} is past the ${fmt(meta.warn)} ${meta.better === 'low' ? 'limit' : 'floor'}.`}`;
  }

  const csv = (): (string | number)[][] => [[DIM_LABEL[eff], `${meta.label} (${WINDOW_LABEL[span].toLowerCase()})`, `Change ${DELTA_LABEL[span]}`, 'Stores', 'Stores past threshold', ...dayLabels(TREND_DAYS)], ...(pinned ? [pinned] : []).concat(raw).map((r) => [r.label, Number(r.value.toFixed(2)), Number(r.delta.toFixed(2)), r.stores, r.over, ...r.spark.map((v) => (Number.isNaN(v) ? '' : Number(v.toFixed(2))))])];

  const measureGroups = useMemo(() => {
    const rest = KPI_IDS.filter((k) => !topicMeasures.includes(k));
    const item = (k: KpiId) => ({ id: k, label: KPI_META[k].label });
    return [...(topicMeasures.length ? [{ title: 'This topic', items: topicMeasures.map(item) }] : []), { title: topicMeasures.length ? 'Everything else' : undefined, items: rest.map(item) }];
  }, [topicMeasures]);

  const wide = width >= 820;
  const narrow = width < 560;
  // The overall trend sits beside the headline numbers, except where the view below already is a trend.
  const showTrend = view === 'compare' || view === 'table';
  const band = wide && showTrend;
  const labels = dayLabels(days);
  const cut = (s: number[]) => s.slice(-days);
  const lines = shown.slice(0, 6);
  const picked = lines.find((r) => r.key === pick) ?? lines.find((r) => r.mine) ?? lines[0];
  const changed = metric !== preset.metric || focus.length !== (preset.focus?.length ?? 0) || view !== (preset.view ?? 'compare') || period !== (preset.period ?? 'today') || best !== !!preset.best || split !== (preset.split && preset.split !== 'day' ? preset.split : defaultSplit(scope, preset.focus));

  const trendOverall = (height: number) => (
    <>
      <LineChart
        labels={dayLabels(TREND_DAYS)}
        series={[...(hasContext ? [{ key: contextShort, values: ctxSeries, muted: true, dashed: true }] : []), { key: single ? 'This store' : 'Selection', values: selSeries, color: VIZ.series1 }]}
        format={fmt}
        target={{ value: meta.target, label: `target ${fmt(meta.target)}` }}
        height={height}
        area={!hasContext}
      />
      {hasContext && (
        <div style={{ marginTop: 6 }}>
          <Legend items={[{ label: selectionLabel, color: VIZ.series1, line: true }, { label: contextLabel, color: VIZ.context, line: true, dashed: true }]} />
        </div>
      )}
    </>
  );

  return (
    <section ref={box} className="card" aria-label={`${meta.label}, customisable chart`} style={{ padding: '16px 18px 18px', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.25 }}>{title}</h2>
          <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 2 }}>{sub}</div>
        </div>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, flex: 'none' }}>
          {(changed || preset.question) && onReset && (
            <button className="btn ghost sm" onClick={onReset} title="Back to this topic's starting chart">
              <Icon name="reset" size={13} />
              Reset
            </button>
          )}
          <button className="btn sm" onClick={() => openReach({ person: ownerOfArea(meta.area), context: { kpi: metric, subject: title, body: `${read || `${meta.label} is ${fmt(head.value)} across ${where}.`}\n\n(${meta.label} · by ${DIM_LABEL[eff].toLowerCase()} · ${WINDOW_LABEL[span].toLowerCase()} · ${sub})`, attach: 'this chart' } })}>
            <Icon name="chat" size={13} />
            Send to the owner
          </button>
          {can(roleId, 'export') && (
            <button
              className="btn sm"
              onClick={() => {
                downloadCsv(`${metric}-by-${eff}.csv`, csv());
                say('Exported as CSV');
              }}
            >
              <Icon name="download" size={13} />
              Export
            </button>
          )}
        </span>
      </div>

      {/* How to look at it. Which stores are in is the filter row above. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '12px 0 0' }}>
        <Menu label="Measure" value={metric} groups={measureGroups} onPick={(k) => { setMetric(k); setPick(null); }} width={280} />
        {!single && <Menu label="Split by" value={split} groups={[{ items: SPLITS.map((d) => ({ id: d, label: DIM_LABEL[d] })) }]} onPick={(d) => { setSplit(d); setAll(false); setPick(null); }} width={180} />}
        <Segmented size="sm" value={view} options={VIEWS} onChange={setView} />
        <span style={{ marginLeft: wide ? 'auto' : 0 }}>
          <Segmented size="sm" value={span} options={(view === 'trend' || view === 'heatmap' ? (['7d', '30d'] as Window[]) : (['today', '7d', '30d'] as Window[])).map((w) => ({ id: w, label: w === 'today' ? 'Today' : w === '7d' ? '7 days' : '30 days' }))} onChange={setPeriod} />
        </span>
      </div>
      {focus.length > 0 && (
        <nav aria-label="Drill-down" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: 10, fontSize: 13 }}>
          <button className="linkish" onClick={() => { setFocus([]); setSplit(defaultSplit(scope)); }}>
            {placeLabel}
          </button>
          {focus.map((c, i) => (
            <span key={c.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Icon name="chevronRight" size={12} color={STYLE.textFaint} />
              {i === focus.length - 1 ? (
                <span style={{ fontWeight: 600 }}>{c.key}</span>
              ) : (
                <button className="linkish" onClick={() => { const f = focus.slice(0, i + 1); setFocus(f); setSplit(defaultSplit(scope, f)); }}>
                  {c.key}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}

      {!reporting.length ? (
        <div style={{ marginTop: 16 }}>
          <Empty text={selection.length ? `None of these ${fmtInt(selection.length)} stores report ${meta.label.toLowerCase()}. Pick another measure or loosen a filter.` : 'No stores match. Loosen a filter above.'} />
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: band ? 'minmax(0, 1fr) minmax(0, 1.2fr)' : 'minmax(0, 1fr)', gap: band ? 30 : 16, alignItems: 'center', margin: '16px 0 0', padding: '14px 0', borderTop: `1px solid ${STYLE.rule}`, borderBottom: `1px solid ${STYLE.rule}` }}>
            <div style={{ display: 'grid', gridTemplateColumns: band || narrow ? '1fr 1fr' : 'repeat(4, minmax(0, 1fr))', gap: band ? '18px 20px' : '14px 20px' }}>
              <Fact value={fmt(head.value)} caption={`${selectionLabel}, ${WINDOW_LABEL[span].toLowerCase()}`} flag={severity(meta, head.value) > 0} />
              <Fact value={fmtChange(meta, head.delta)} caption={`${betterWord(meta, head.delta) === 'level' ? 'about level' : betterWord(meta, head.delta)} ${DELTA_LABEL[span]}`} />
              <Fact value={`${fmtInt(over)} of ${fmtInt(reporting.length)}`} caption={`${reporting.length === 1 ? 'store' : 'stores'} past the ${fmt(meta.warn)} ${meta.better === 'low' ? 'limit' : 'floor'} now`} flag={over > 0} />
              {hasContext && !Number.isNaN(ctx.value) ? <Fact value={fmtChange(meta, gap)} caption={`${isFlat(meta, gap) ? 'level with' : `${betterWord(meta, gap)} than`} ${contextLabel} (${fmt(ctx.value)})`} /> : <Fact value={fmtChange(meta, head.value - meta.target)} caption={`${isFlat(meta, head.value - meta.target) ? 'on' : betterWord(meta, head.value - meta.target) === 'better' ? 'ahead of' : 'short of'} the ${fmt(meta.target)} target`} />}
            </div>
            {(band || (showTrend && !wide)) && (
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginBottom: 2 }}>Last 30 days, daily mean per store</div>
                {trendOverall(150)}
              </div>
            )}
          </div>
          {read && <p style={{ fontSize: 14.5, margin: '12px 0 0', maxWidth: 820 }}>{read}</p>}

          <div style={{ marginTop: 14 }}>
            {view === 'compare' && (
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '0 0 8px' }}>
                  By {DIM_LABEL[eff].toLowerCase()}
                  {widened && !single && <span style={{ fontWeight: 400, color: STYLE.textMuted }}> · across {contextLabel}, yours marked</span>}
                  {single && <span style={{ fontWeight: 400, color: STYLE.textMuted }}> · stores in {contextLabel}</span>}
                </h3>
                <CompareRows rows={[...(pinned ? [pinned] : []), ...shown]} meta={meta} target={meta.target} bench={hasContext && !widened ? ctx.value : undefined} benchLabel={contextLabel} deltaLabel={DELTA_LABEL[span]} onRow={rowClick} rowHint={rowHint} narrow={narrow} />
                {raw.length > 1 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, fontSize: 12.5, color: STYLE.textMuted, marginTop: 8, paddingLeft: 8 }}>
                    <span>
                      {raw.length > shown.length ? `${shown.length} of ${fmtInt(raw.length)} shown, ${best ? 'best' : 'furthest off'} first` : best ? 'Best first' : 'Furthest off first'}
                      {rowHint ? `. ${rowHint}` : ''}
                    </span>
                    <button className="linkish" style={{ fontSize: 12.5 }} onClick={() => setBest((b) => !b)}>
                      {best ? 'Show furthest off first' : 'Show best first'}
                    </button>
                    {(raw.length > shown.length || all) && raw.length > 10 && (
                      <button className="linkish" style={{ fontSize: 12.5 }} onClick={() => setAll((a) => !a)}>
                        {all ? 'Show fewer' : `Show ${raw.length > 60 ? 'the first 60' : `all ${raw.length}`}`}
                      </button>
                    )}
                  </div>
                )}
                {storeRows.length > 0 && (
                  <div style={{ marginTop: 18 }}>
                    <h3 style={{ fontSize: 13.5, fontWeight: 600, margin: '0 0 8px' }}>
                      The {storeRows.length === 1 ? 'store' : `${storeRows.length} stores`} in this selection
                    </h3>
                    <CompareRows rows={storeRows} meta={meta} target={meta.target} bench={head.value} benchLabel="selection" deltaLabel={DELTA_LABEL[span]} onRow={onRow} rowHint="Click to open the store." narrow={narrow} />
                  </div>
                )}
              </div>
            )}

            {view === 'trend' &&
              (lines.length > 1 ? (
                <>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                    {lines.map((r) => (
                      <button key={r.key} className={`chip ${r.key === picked?.key ? 'on' : ''}`} aria-pressed={r.key === picked?.key} onClick={() => setPick(r.key)}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                  <LineChart labels={labels} series={[...lines.filter((r) => r.key !== picked?.key).map((r) => ({ key: r.label, values: cut(r.spark), muted: true })), ...(picked ? [{ key: picked.label, values: cut(picked.spark), color: VIZ.series1 }] : [])]} format={fmt} target={{ value: meta.target, label: `target ${fmt(meta.target)}` }} height={280} />
                  <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 6 }}>
                    {raw.length > lines.length ? `The ${lines.length} ${best ? 'best' : 'furthest off'} of ${fmtInt(raw.length)} ${PLURAL[eff]}. ` : ''}Pick a line to bring it forward. Each is the daily mean per store.
                  </div>
                </>
              ) : (
                trendOverall(280)
              ))}

            {view === 'heatmap' && (
              <Heatmap rows={shown.map((r) => r.label)} cols={labels} value={(r, c) => cut(shown[r].spark)[c]} format={fmt} labelWidth={narrow ? 110 : 170} cellH={24} darkIs={meta.better === 'high' ? 'less' : 'more'} colEvery={days > 12 ? 3 : 1} unitNote={`darker is ${meta.better === 'high' ? 'lower' : 'higher'}, the side that needs attention`} />
            )}

            {view === 'table' && (
              <div className="scroll" style={{ overflowX: 'auto' }}>
                <table className="tnum" style={{ width: '100%', minWidth: 520 }}>
                  <thead>
                    <tr>
                      {[DIM_LABEL[eff], WINDOW_LABEL[span], 'Change', 'To target', 'Stores', 'Past threshold'].map((h, i) => (
                        <th key={h} style={{ fontSize: 12, fontWeight: 400, color: STYLE.textMuted, textAlign: i ? 'right' : 'left', padding: '0 0 6px 12px', paddingLeft: i ? 12 : 0, whiteSpace: 'nowrap' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...(pinned ? [pinned] : []), ...raw.slice(0, 60)].map((r) => {
                      const cell: React.CSSProperties = { fontSize: 13.5, textAlign: 'right', padding: '7px 0 7px 12px', borderTop: `1px solid ${STYLE.rule}`, whiteSpace: 'nowrap' };
                      const strong = r.mine || r.pinned;
                      return (
                        <tr key={r.key} style={{ background: r.pinned ? STYLE.plane : undefined }}>
                          <td style={{ ...cell, textAlign: 'left', paddingLeft: 0, fontWeight: strong ? 600 : 400, whiteSpace: 'normal' }}>
                            {rowClick && !r.pinned ? (
                              <button className="linkish" style={{ textDecoration: 'none', fontSize: 13.5, fontWeight: strong ? 600 : 400, textAlign: 'left' }} onClick={() => onRow(r)} title={rowHint}>
                                {r.label}
                              </button>
                            ) : (
                              r.label
                            )}
                          </td>
                          <td style={{ ...cell, fontWeight: 600 }}>
                            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              {severity(meta, r.value) > 0 && <span style={{ width: 7, height: 7, borderRadius: 2, background: ACCENT }} />}
                              {fmt(r.value)}
                            </span>
                          </td>
                          <td style={cell}>{fmtChange(meta, r.delta)}</td>
                          <td style={cell}>{fmtChange(meta, r.value - meta.target)}</td>
                          <td style={cell}>{fmtInt(r.stores)}</td>
                          <td style={cell}>{r.stores > 1 ? `${fmtInt(r.over)} (${Math.round((r.over / r.stores) * 100)}%)` : r.over ? 'Yes' : 'No'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 8 }}>
                  {raw.length > 60 ? `The first 60 of ${fmtInt(raw.length)}, ${best ? 'best' : 'furthest off'} first. Export for the rest. ` : ''}Change is {DELTA_LABEL[span]}.
                </div>
              </div>
            )}
          </div>
        </>
      )}
      {preset.note && <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 12 }}>{preset.note}</div>}
    </section>
  );
}
