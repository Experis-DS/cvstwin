import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { useScope } from '../scene/useWorldData';
import { STYLE, ACCENT, VIZ } from '../style/tokens';
import { KPI_META, readKpi, formatKpi, type KpiId, type StoreNode } from '../data/rollup';
import { kpiTrend } from '../data/dataset';
import { describeFilters, featureTags } from '../data/stores';
import { personFor } from '../data/people';
import { zoneForKpi } from '../data/links';
import { fmtHour, SCENARIOS } from '../data/metrics';
import { EVENTS, FLU_LEVELS, fluByRegion, WEATHER } from '../data/world';
import { Icon, StatusMark, fmtInt, fmtCompact } from './kit';
import { Spark } from './viz';
import { LensNumber } from './Lens';
import { PersonChip } from './Reach';
import type { StoreConfig } from '../config/types';

/** Seven-day trend for a few KPIs over a set of stores, computed after first paint so the rail never blocks the map. */
export function useTrends(kpis: KpiId[], stores: StoreConfig[], scenarios: string[], days = 7) {
  const [trends, setTrends] = useState<Partial<Record<KpiId, number[]>>>({});
  const key = `${kpis.join(',')}|${stores.length}|${stores[0]?.id ?? ''}|${stores[stores.length - 1]?.id ?? ''}|${scenarios.join('+')}|${days}`;
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      const out: Partial<Record<KpiId, number[]>> = {};
      for (const k of kpis) out[k] = kpiTrend(k, stores, days, scenarios).map((p) => p.value);
      if (live) setTrends(out);
    }, 60);
    return () => {
      live = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return trends;
}

export function KpiTile({ id, nodes, trend, compact = false }: { id: KpiId; nodes: StoreNode[]; trend?: number[]; compact?: boolean }) {
  const read = useMemo(() => readKpi(nodes, id), [nodes, id]);
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12.5, color: STYLE.textMuted, display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
        <StatusMark status={read.status} size={7} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{read.meta.short}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, marginTop: 2 }}>
        <LensNumber target={{ kpi: id }} style={{ fontSize: compact ? 22 : 26, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.1 }}>
          <span className="pnum">{read.meta.agg === 'sum' ? fmtCompact(read.raw) : read.value}</span>
        </LensNumber>
        {trend && <Spark values={trend} width={64} height={24} />}
      </div>
      <div style={{ fontSize: 11.5, color: STYLE.textMuted, marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{read.delta}</div>
    </div>
  );
}

/** What the overlays say, in words: the same three feeds the map draws. */
function AroundTheStores() {
  const overlays = useApp((s) => s.overlays);
  const scenarios = useApp((s) => s.scenarios);
  const { scope } = useScope();
  const rows: { key: string; icon: 'layers' | 'pin' | 'info'; title: string; detail: string; on: boolean }[] = [];
  if (overlays.weather)
    for (const w of WEATHER) {
      const on = scenarios.includes(w.scenario);
      if (on) rows.push({ key: w.id, icon: 'layers', title: w.label, detail: w.detail, on });
    }
  if (overlays.flu) {
    const flu = fluByRegion(scenarios.includes('fluSurge')).filter((f) => scope.kind === 'estate' || f.region === scope.region);
    for (const f of flu.slice(0, scope.kind === 'estate' ? 3 : 1)) rows.push({ key: `flu-${f.region}`, icon: 'info', title: `${f.region}: ${FLU_LEVELS[Math.round(f.level) - 1].toLowerCase()} cold and flu activity`, detail: `${f.high} of ${f.markets} markets at high or very high`, on: f.level >= 3.5 });
  }
  if (overlays.events) {
    const ev = EVENTS.filter((e) => scope.kind === 'estate' || (scope.district ? scope.district.startsWith(e.market) : true)).slice(0, 3);
    for (const e of ev) rows.push({ key: e.id, icon: 'pin', title: `${e.market}: ${e.name}`, detail: `${e.when} · about ${fmtInt(e.crowd)} people · ${e.stores} stores within walking distance`, on: scenarios.includes('festival') });
  }
  if (!rows.length) return null;
  return (
    <section style={{ marginTop: 18 }}>
      <h3 style={{ fontSize: 13.5, fontWeight: 600 }}>Around the stores</h3>
      <ul style={{ marginTop: 6 }}>
        {rows.map((r) => (
          <li key={r.key} style={{ display: 'flex', gap: 9, padding: '7px 0', borderTop: `1px solid ${STYLE.rule}` }}>
            <Icon name={r.icon} size={15} color={r.on ? ACCENT : STYLE.textMuted} style={{ marginTop: 2 }} />
            <span>
              <span style={{ display: 'block', fontSize: 13.5 }}>{r.title}</span>
              <span style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>{r.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The rail beside the map: the current seat's slice of the estate — its lead numbers and the stores that need someone. */
export function RightRail() {
  const { view, role, scope, queue, filters, filtered } = useScope();
  const scenarios = useApp((s) => s.scenarios);
  const hour = useApp((s) => s.hour);
  const flyIn = useApp((s) => s.flyIn);
  const setPage = useApp((s) => s.setPage);
  const setMapFocus = useApp((s) => s.setMapFocus);
  const stores = useMemo(() => view.map((n) => n.store), [view]);
  const trends = useTrends(role.focus, stores, scenarios);
  const active = SCENARIOS.filter((s) => scenarios.includes(s.id));
  return (
    <aside className="card scroll" style={{ position: 'fixed', top: 68, right: 16, bottom: 80, width: 430, zIndex: 30, padding: '14px 16px 16px', boxShadow: STYLE.shadowSm }} aria-label="Estate summary">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-0.01em' }}>{scope.label}</h2>
        <span className="tnum" style={{ fontSize: 13, color: STYLE.textMuted }}>{fmtInt(view.length)} stores</span>
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setPage('dashboard')} title="Every priority for these stores on one page (D)">
          <Icon name="chart" size={14} />
          Dashboard
        </button>
      </div>
      <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 1 }}>
        {filtered ? `${describeFilters(filters)} · ` : ''}as of {fmtHour(hour)}
        {active.length ? ` · ${active.map((s) => s.short ?? s.label).join(', ')}` : ''}
      </div>

      {view.length === 0 ? (
        <div style={{ fontSize: 13.5, color: STYLE.textMuted, marginTop: 18 }}>No stores match these filters in {scope.label}. Clear a filter to bring them back.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px 18px', marginTop: 16 }}>
            {role.focus.map((k) => (
              <KpiTile key={k} id={k} nodes={view} trend={trends[k]} />
            ))}
          </div>
          <div style={{ fontSize: 11.5, color: STYLE.textFaint, marginTop: 10 }}>Click any number for its chart, peers and owner.</div>

          <section style={{ marginTop: 18 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <h3 style={{ fontSize: 13.5, fontWeight: 600 }}>Needs someone now</h3>
              <span style={{ fontSize: 12, color: STYLE.textMuted }}>most urgent first</span>
            </div>
            <ul style={{ marginTop: 6 }}>
              {queue.slice(0, 6).map((n) => {
                const meta = KPI_META[n.worst];
                const manager = personFor(n.worst === 'waitRx' || n.worst === 'waitDrive' ? 'pharmacyManager' : 'storeManager', n.store);
                return (
                  <li key={n.store.id} style={{ padding: '9px 0', borderTop: `1px solid ${STYLE.rule}` }} onMouseEnter={() => setMapFocus(n.store.id)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <StatusMark status={n.urgency >= 0.5 ? 'act' : n.urgency > 0 ? 'watch' : 'good'} />
                      <button className="linkish" style={{ fontSize: 14, fontWeight: 600, textDecoration: 'none' }} onClick={() => flyIn(n.store.id, { zoneId: zoneForKpi(n.worst) })} title="Open this store's twin at the problem">
                        {n.store.name}
                      </button>
                      <span className="tnum" style={{ fontSize: 12, color: STYLE.textFaint }}>#{n.store.number}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, paddingLeft: 16 }}>
                      <LensNumber target={{ kpi: n.worst, storeId: n.store.id }} style={{ fontSize: 13 }}>
                        {meta.label} <b className="tnum" style={{ fontWeight: 600 }}>{formatKpi(meta, n.kpis[n.worst])}</b>
                      </LensNumber>
                      <span style={{ fontSize: 12, color: STYLE.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[n.store.area, ...featureTags(n.store).slice(0, 2)].join(' · ')}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7, paddingLeft: 16 }}>
                      <PersonChip compact person={manager} context={{ storeId: n.store.id, zoneId: zoneForKpi(n.worst), kpi: n.worst, subject: `${meta.label} at ${n.store.name}`, body: `${meta.label} is ${formatKpi(meta, n.kpis[n.worst])} at ${n.store.name} #${n.store.number} as of ${fmtHour(hour)} — past the ${meta.better === 'high' ? 'floor' : 'limit'} of ${formatKpi(meta, meta.warn)}.\n\nWhat do you need from me to bring it back?`, attach: 'live camera frame' }} />
                      <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => flyIn(n.store.id, { zoneId: zoneForKpi(n.worst) })}>
                        <Icon name="cube" size={13} />
                        Open twin
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
          <AroundTheStores />
        </>
      )}
      <div style={{ fontSize: 11.5, color: STYLE.textFaint, marginTop: 14, display: 'flex', gap: 6, alignItems: 'center' }}>
        <span style={{ width: 9, height: 9, borderRadius: 2, background: VIZ.contextSoft }} /> Synthetic data for demonstration. No store, shopper or colleague shown is real.
      </div>
    </aside>
  );
}
