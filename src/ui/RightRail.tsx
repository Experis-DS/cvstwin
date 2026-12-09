import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { useScope } from '../scene/useWorldData';
import { STYLE } from '../style/tokens';
import { KPI_META, readKpi, formatKpi, type KpiId, type StoreNode } from '../data/rollup';
import { kpiTrend } from '../data/dataset';
import { describeFilters } from '../data/stores';
import { zoneForKpi } from '../data/links';
import { Icon, StatusMark, fmtInt, fmtCompact } from './kit';
import { Spark } from './viz';
import { LensNumber } from './Lens';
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

/** The panel beside the map: this seat's lead numbers and the stores that need someone. Nothing else. */
export function RightRail() {
  const { view, role, scope, queue, filters, filtered } = useScope();
  const flyIn = useApp((s) => s.flyIn);
  const setPage = useApp((s) => s.setPage);
  const setMapFocus = useApp((s) => s.setMapFocus);
  return (
    <aside className="card scroll" style={{ position: 'fixed', top: 68, right: 16, maxHeight: 'calc(100vh - 84px)', width: 340, zIndex: 30, padding: '14px 16px 12px', boxShadow: STYLE.shadowSm }} aria-label="Summary of these stores">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-0.01em' }}>{scope.label}</h2>
        <span className="tnum" style={{ fontSize: 13, color: STYLE.textMuted }}>{fmtInt(view.length)} stores</span>
      </div>
      {filtered && <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 1 }}>{describeFilters(filters)}</div>}

      {view.length === 0 ? (
        <div style={{ fontSize: 13.5, color: STYLE.textMuted, marginTop: 14 }}>No stores match these filters in {scope.label}. Clear a filter to bring them back.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 16px', marginTop: 14 }}>
            {role.focus.slice(0, 4).map((k) => (
              <KpiTile key={k} id={k} nodes={view} compact />
            ))}
          </div>

          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginTop: 18 }}>Needs someone now</h3>
          <ul style={{ marginTop: 4 }}>
            {queue.slice(0, 4).map((n) => {
              const meta = KPI_META[n.worst];
              return (
                <li key={n.store.id} style={{ borderTop: `1px solid ${STYLE.rule}` }} onMouseEnter={() => setMapFocus(n.store.id)} onMouseLeave={() => setMapFocus(null)}>
                  <button onClick={() => flyIn(n.store.id, { zoneId: zoneForKpi(n.worst) })} title="Open this store at the problem" style={{ display: 'grid', gridTemplateColumns: '14px minmax(0, 1fr) auto', gap: 8, alignItems: 'center', width: '100%', textAlign: 'left', padding: '9px 0', border: 'none', background: 'none' }}>
                    <StatusMark status={n.urgency >= 0.5 ? 'act' : n.urgency > 0 ? 'watch' : 'good'} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.store.name}</span>
                      <span className="tnum" style={{ display: 'block', fontSize: 12.5, color: STYLE.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {meta.label} {formatKpi(meta, n.kpis[n.worst])}
                      </span>
                    </span>
                    <Icon name="chevronRight" size={15} color={STYLE.textFaint} />
                  </button>
                </li>
              );
            })}
          </ul>
          <button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: 10 }} onClick={() => setPage('dashboard')} title="Every priority for these stores on one page (D)">
            <Icon name="chart" size={14} />
            Open the dashboard
          </button>
        </>
      )}
    </aside>
  );
}
