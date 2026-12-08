import { useMemo, useState, type ReactNode } from 'react';
import { STYLE, VIZ, ACCENT } from '../style/tokens';
import { useWidth } from './kit';

/**
 * Charts. Hand-drawn SVG against one small set of rules (see STYLE.md →
 * Charts): thin marks, hairline solid grid, one blue for magnitude, gray for
 * context, CVS red only for "this needs you". Text never wears the data
 * colour. Every chart answers hover and keyboard focus with the same
 * readout, and every value it shows is also in the table or list beside it.
 */

const INK = STYLE.text;
const INK2 = STYLE.textMuted;
const axisText = { fontSize: 11.5, fill: INK2, fontFamily: STYLE.font } as const;

/* ---------- tooltip ---------- */

interface TipState {
  x: number;
  y: number;
  body: ReactNode;
}

function Tip({ tip, width }: { tip: TipState | null; width: number }) {
  if (!tip) return null;
  const flip = tip.x > width - 190;
  return (
    <div role="status" style={{ position: 'absolute', left: tip.x, top: tip.y, transform: `translate(${flip ? 'calc(-100% - 12px)' : '12px'}, -50%)`, pointerEvents: 'none', background: STYLE.surface, border: `1px solid ${STYLE.ruleStrong}`, borderRadius: 8, boxShadow: STYLE.shadow, padding: '7px 10px', fontSize: 12.5, lineHeight: 1.35, whiteSpace: 'nowrap', zIndex: 5, color: INK }}>
      {tip.body}
    </div>
  );
}

export function TipRow({ color, dashed, value, name }: { color?: string; dashed?: boolean; value: string; name: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
      {color && <span style={{ width: 12, height: 0, borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}`, flex: 'none' }} />}
      <span className="tnum" style={{ fontWeight: 600 }}>{value}</span>
      <span style={{ color: INK2 }}>{name}</span>
    </div>
  );
}

/* ---------- scales ---------- */

function niceTicks(lo: number, hi: number, n = 3): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.ceil(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 1e-6; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

/* ---------- sparkline ---------- */

export function Spark({ values, width = 84, height = 26, color = VIZ.context }: { values: number[]; width?: number; height?: number; color?: string }) {
  const vals = values.filter((v) => !Number.isNaN(v));
  if (vals.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const X = (i: number) => 4 + (i / (values.length - 1)) * (width - 9);
  const Y = (v: number) => height - 5 - ((v - min) / (max - min || 1)) * (height - 10);
  let d = '';
  values.forEach((v, i) => {
    if (!Number.isNaN(v)) d += `${d ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
  });
  const last = values.length - 1;
  return (
    <svg width={width} height={height} style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={X(last)} cy={Y(values[last])} r={3.5} fill={INK} stroke={STYLE.surface} strokeWidth={2} />
    </svg>
  );
}

/* ---------- line chart ---------- */

export interface LineSeries {
  key: string;
  values: number[];
  color?: string;
  /** Context series: gray, thinner. */
  muted?: boolean;
  dashed?: boolean;
}

export function LineChart({ series, labels, height = 170, format, target, nowIndex, nowLabel = 'now', zero = false, area = false, xEvery }: { series: LineSeries[]; labels: string[]; height?: number; format: (n: number) => string; target?: { value: number; label: string }; nowIndex?: number; nowLabel?: string; zero?: boolean; area?: boolean; xEvery?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(480);
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;
  const all = series.flatMap((s) => s.values).filter((v) => !Number.isNaN(v));
  if (target) all.push(target.value);
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (zero) lo = Math.min(0, lo);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.14;
  lo = zero ? lo : lo - pad;
  hi = hi + pad;
  const ticks = niceTicks(lo, hi, 3);
  const multi = series.length > 1;
  const m = { l: 46, r: multi ? 96 : 18, t: 10, b: 24 };
  const pw = Math.max(40, w - m.l - m.r);
  const ph = height - m.t - m.b;
  const X = (i: number) => m.l + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
  const Y = (v: number) => m.t + ph - ((v - lo) / (hi - lo || 1)) * ph;
  const path = (vals: number[]) => {
    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (Number.isNaN(v)) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const col = (s: LineSeries, i: number) => s.color ?? (s.muted ? VIZ.context : i === 0 ? VIZ.series1 : VIZ.context);
  const every = xEvery ?? Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 62))));
  // End labels, nudged apart when two lines finish close together.
  const ends = series.map((s, i) => ({ i, key: s.key, y: Y(s.values[s.values.length - 1]) })).filter((e) => !Number.isNaN(e.y)).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 14) ends[k].y = ends[k - 1].y + 14;
  const onMove = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - m.l) / pw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <svg width={w} height={height} style={{ display: 'block' }} role="img" aria-label={`${series.map((s) => s.key).join(' and ')} over ${n} points`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + pw} y1={Y(t)} y2={Y(t)} stroke={VIZ.grid} strokeWidth={1} />
            <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" className="tnum" {...axisText}>
              {format(t)}
            </text>
          </g>
        ))}
        <line x1={m.l} x2={m.l + pw} y1={m.t + ph} y2={m.t + ph} stroke={VIZ.axis} strokeWidth={1} />
        {labels.map((l, i) => (i === n - 1 || (i % every === 0 && n - 1 - i >= every * 0.75) ? (false ? null : (
          <text key={i} x={X(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} {...axisText}>
            {l}
          </text>
        )) : null))}
        {target && (
          <g>
            <line x1={m.l} x2={m.l + pw} y1={Y(target.value)} y2={Y(target.value)} stroke={INK} strokeWidth={1} strokeDasharray="1 4" strokeLinecap="round" />
            <text x={m.l + 4} y={Y(target.value) - 5} {...axisText} fill={INK}>
              {target.label}
            </text>
          </g>
        )}
        {nowIndex !== undefined && nowIndex >= 0 && nowIndex < n && (
          <g>
            <line x1={X(nowIndex)} x2={X(nowIndex)} y1={m.t} y2={m.t + ph} stroke={ACCENT} strokeWidth={1} />
            <text x={X(nowIndex) + (nowIndex > n * 0.8 ? -4 : 4)} y={m.t + 9} textAnchor={nowIndex > n * 0.8 ? 'end' : 'start'} {...axisText} fill={INK}>
              {nowLabel}
            </text>
          </g>
        )}
        {area && series[0] && <path d={`${path(series[0].values)}L${X(n - 1)} ${m.t + ph}L${X(0)} ${m.t + ph}Z`} fill={col(series[0], 0)} opacity={0.1} />}
        {series.map((s, i) => (
          <path key={s.key} d={path(s.values)} fill="none" stroke={col(s, i)} strokeWidth={s.muted ? 1.5 : 2} strokeDasharray={s.dashed ? '4 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {series.map((s, i) => {
          const v = s.values[s.values.length - 1];
          return Number.isNaN(v) ? null : <circle key={s.key} cx={X(n - 1)} cy={Y(v)} r={4} fill={col(s, i)} stroke={STYLE.surface} strokeWidth={2} />;
        })}
        {multi &&
          ends.map((e) => (
            <text key={e.key} x={m.l + pw + 10} y={e.y + 4} fontSize={12} fill={INK} fontFamily={STYLE.font}>
              {e.key.length > 13 ? `${e.key.slice(0, 12)}…` : e.key}
            </text>
          ))}
        {hover !== null && (
          <g>
            <line x1={X(hover)} x2={X(hover)} y1={m.t} y2={m.t + ph} stroke={VIZ.axis} strokeWidth={1} />
            {series.map((s, i) => (Number.isNaN(s.values[hover]) ? null : <circle key={s.key} cx={X(hover)} cy={Y(s.values[hover])} r={4} fill={col(s, i)} stroke={STYLE.surface} strokeWidth={2} />))}
          </g>
        )}
      </svg>
      <Tip
        width={w}
        tip={
          hover === null
            ? null
            : {
                x: X(hover),
                y: m.t + ph / 2,
                body: (
                  <>
                    <div style={{ color: INK2, marginBottom: 3 }}>{labels[hover]}</div>
                    {series.map((s, i) => (Number.isNaN(s.values[hover]) ? null : <TipRow key={s.key} color={col(s, i)} dashed={s.dashed} value={format(s.values[hover])} name={s.key} />))}
                  </>
                ),
              }
        }
      />
    </div>
  );
}

/* ---------- ranked rows: bars from zero, or dots on a zoomed scale when the values sit close together ---------- */

export interface RankRow {
  key: string;
  label: string;
  value: number;
  sub?: string;
  /** Past its threshold: gets the red mark. */
  flagged?: boolean;
  /** The row the reader came from (their store, their district). */
  highlight?: boolean;
  note?: string;
  onClick?: () => void;
}

export function RankedRows({ rows, format, target, labelWidth = 150, mode }: { rows: RankRow[]; format: (n: number) => string; target?: number; labelWidth?: number; mode?: 'bar' | 'dot' }) {
  const [hover, setHover] = useState<string | null>(null);
  const vals = rows.map((r) => r.value).filter((v) => !Number.isNaN(v));
  if (!vals.length) return <Empty text="Nothing reports this measure in the current selection." />;
  const min = Math.min(...vals, target ?? Infinity);
  const max = Math.max(...vals, target ?? -Infinity);
  const dot = mode ? mode === 'dot' : min / (max || 1) > 0.62;
  const span = max - min || 1;
  const lo = dot ? min - span * 0.18 : 0;
  const hi = dot ? max + span * 0.12 : max * 1.02;
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  return (
    <div role="list" style={{ display: 'grid', rowGap: 2 }}>
      {rows.map((r) => {
        const on = hover === r.key;
        const Tag = r.onClick ? 'button' : 'div';
        return (
          <Tag key={r.key} role="listitem" onClick={r.onClick} onMouseEnter={() => setHover(r.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(r.key)} onBlur={() => setHover(null)} title={`${r.label}: ${format(r.value)}${r.sub ? ` · ${r.sub}` : ''}${r.flagged ? ' · past threshold' : ''}`} style={{ display: 'grid', gridTemplateColumns: `${labelWidth}px 1fr 70px`, alignItems: 'center', columnGap: 10, padding: '5px 6px', margin: '0 -6px', border: 'none', borderRadius: 6, background: on && r.onClick ? STYLE.plane : 'transparent', textAlign: 'left', cursor: r.onClick ? 'pointer' : 'default', width: 'calc(100% + 12px)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: r.flagged ? ACCENT : 'transparent', flex: 'none' }} />
              <span style={{ fontSize: 13.5, fontWeight: r.highlight ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            </span>
            <span style={{ position: 'relative', height: 16, display: 'block' }}>
              {dot ? (
                <>
                  <span style={{ position: 'absolute', left: 0, right: 0, top: 7.5, height: 1, background: VIZ.grid }} />
                  {target !== undefined && <span style={{ position: 'absolute', left: pct(target), top: 2, width: 1, height: 12, background: INK }} />}
                  <span style={{ position: 'absolute', left: pct(r.value), top: 3, width: 10, height: 10, marginLeft: -5, borderRadius: '50%', background: r.highlight ? INK : VIZ.series1, boxShadow: `0 0 0 2px ${STYLE.surface}` }} />
                </>
              ) : (
                <>
                  <span style={{ position: 'absolute', left: 0, top: 3, height: 10, width: pct(r.value), background: r.highlight ? INK : VIZ.series1, borderRadius: '0 4px 4px 0' }} />
                  {target !== undefined && <span style={{ position: 'absolute', left: pct(target), top: 0, width: 1, height: 16, background: INK }} />}
                </>
              )}
            </span>
            <span className="tnum" style={{ fontSize: 13.5, textAlign: 'right', fontWeight: r.highlight ? 600 : 400 }}>
              {format(r.value)}
            </span>
            {(r.sub || r.note) && <span style={{ gridColumn: '1 / -1', fontSize: 11.5, color: INK2, paddingLeft: 14, marginTop: -2 }}>{[r.sub, r.note].filter(Boolean).join(' · ')}</span>}
          </Tag>
        );
      })}
    </div>
  );
}

/* ---------- heatmap ---------- */

export function Heatmap({ rows, cols, value, format, cellH = 22, labelWidth = 44, darkIs = 'more', onCell, colEvery = 1, unitNote }: { rows: string[]; cols: string[]; value: (r: number, c: number) => number; format: (n: number) => string; cellH?: number; labelWidth?: number; darkIs?: 'more' | 'less'; onCell?: (r: number, c: number) => void; colEvery?: number; unitNote?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>(480);
  const [tip, setTip] = useState<TipState | null>(null);
  const { lo, hi } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    rows.forEach((_, r) =>
      cols.forEach((__, c) => {
        const v = value(r, c);
        if (!Number.isNaN(v)) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }),
    );
    return { lo, hi };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cols, value]);
  const cw = Math.max(6, (w - labelWidth) / cols.length);
  const shade = (v: number) => {
    if (Number.isNaN(v)) return STYLE.plane;
    let t = (v - lo) / (hi - lo || 1);
    if (darkIs === 'less') t = 1 - t;
    return VIZ.seq[Math.max(0, Math.min(VIZ.seq.length - 1, Math.round(t * (VIZ.seq.length - 1))))];
  };
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }} onPointerLeave={() => setTip(null)}>
      <svg width={w} height={rows.length * cellH + 22} style={{ display: 'block' }} role="img" aria-label={`Heatmap, ${rows.length} rows by ${cols.length} columns`}>
        {rows.map((rl, r) => (
          <g key={rl}>
            <text x={labelWidth - 8} y={r * cellH + cellH / 2 + 4} textAnchor="end" {...axisText} fill={INK}>
              {rl.length > labelWidth / 6.2 ? `${rl.slice(0, Math.floor(labelWidth / 6.2) - 1)}…` : rl}
            </text>
            {cols.map((cl, c) => {
              const v = value(r, c);
              return (
                <rect
                  key={cl + c}
                  x={labelWidth + c * cw + 1}
                  y={r * cellH + 1}
                  width={Math.max(1, cw - 2)}
                  height={cellH - 2}
                  rx={3}
                  fill={shade(v)}
                  tabIndex={onCell ? 0 : undefined}
                  style={{ cursor: onCell ? 'pointer' : 'default', outline: 'none' }}
                  onClick={() => onCell?.(r, c)}
                  onPointerEnter={() => setTip({ x: labelWidth + c * cw + cw / 2, y: r * cellH + cellH / 2, body: <TipRow value={Number.isNaN(v) ? '—' : format(v)} name={`${rl} · ${cl}`} /> })}
                  onFocus={() => setTip({ x: labelWidth + c * cw + cw / 2, y: r * cellH + cellH / 2, body: <TipRow value={Number.isNaN(v) ? '—' : format(v)} name={`${rl} · ${cl}`} /> })}
                />
              );
            })}
          </g>
        ))}
        {cols.map((cl, c) => (c % colEvery === 0 ? (
          <text key={cl + c} x={labelWidth + c * cw + cw / 2} y={rows.length * cellH + 15} textAnchor="middle" {...axisText}>
            {cl}
          </text>
        ) : null))}
      </svg>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 11.5, color: INK2, paddingLeft: labelWidth }}>
        <span className="tnum">{format(darkIs === 'more' ? lo : hi)}</span>
        <span style={{ display: 'inline-flex', gap: 2 }}>
          {[0, 3, 6, 9, 12].map((i) => (
            <span key={i} style={{ width: 18, height: 8, borderRadius: 2, background: VIZ.seq[i] }} />
          ))}
        </span>
        <span className="tnum">{format(darkIs === 'more' ? hi : lo)}</span>
        {unitNote && <span>{unitNote}</span>}
      </div>
      <Tip tip={tip} width={w} />
    </div>
  );
}

/* ---------- funnel ---------- */

export function Funnel({ stages, format }: { stages: { stage: string; value: number; share: number }[]; format: (n: number) => string }) {
  return (
    <div style={{ display: 'grid', rowGap: 8 }}>
      {stages.map((s, i) => {
        const drop = i > 0 ? stages[i - 1].share - s.share : 0;
        return (
          <div key={s.stage} title={`${s.stage}: ${s.share.toFixed(0)}% of approaches (${format(s.value)})`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 3 }}>
              <span>{s.stage}</span>
              <span className="tnum">
                <b style={{ fontWeight: 600 }}>{s.share.toFixed(0)}%</b>
                <span style={{ color: INK2 }}> · {format(s.value)}</span>
              </span>
            </div>
            <div style={{ height: 14, background: STYLE.plane, borderRadius: 4, position: 'relative' }}>
              <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${s.share}%`, background: VIZ.ordinal[Math.min(VIZ.ordinal.length - 1, i + 1)], borderRadius: '0 4px 4px 0' }} />
            </div>
            {i > 0 && drop > 0.5 && <div style={{ fontSize: 11.5, color: INK2, marginTop: 2 }}>{drop.toFixed(0)} of every 100 lost at this step</div>}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- meters ---------- */

export interface MeterRow {
  key: string;
  label: string;
  value: number;
  text: string;
  /** Where the promise sits on the same scale. */
  target?: number;
  max: number;
  /** Past the alert line: the fill turns red and the row says so. */
  act?: boolean;
  watch?: boolean;
  sub?: string;
  onClick?: () => void;
}

export function MeterList({ rows, labelWidth = 140 }: { rows: MeterRow[]; labelWidth?: number }) {
  return (
    <div style={{ display: 'grid', rowGap: 4 }}>
      {rows.map((r) => {
        const Tag = r.onClick ? 'button' : 'div';
        const pct = Math.max(0, Math.min(100, (r.value / r.max) * 100));
        return (
          <Tag key={r.key} onClick={r.onClick} title={`${r.label}: ${r.text}${r.act ? ' · act now' : r.watch ? ' · watch' : ''}`} style={{ display: 'grid', gridTemplateColumns: `${labelWidth}px 1fr 76px`, alignItems: 'center', columnGap: 10, padding: '6px', margin: '0 -6px', border: 'none', borderRadius: 6, background: 'transparent', textAlign: 'left', width: 'calc(100% + 12px)', cursor: r.onClick ? 'pointer' : 'default' }}>
            <span style={{ fontSize: 13.5, minWidth: 0 }}>
              <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
              {r.sub && <span style={{ display: 'block', fontSize: 11.5, color: INK2 }}>{r.sub}</span>}
            </span>
            <span style={{ position: 'relative', height: 8, background: r.act ? STYLE.accentWash : VIZ.seq[0], borderRadius: 4, display: 'block' }}>
              <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: r.act ? ACCENT : VIZ.series1, borderRadius: 4 }} />
              {r.target !== undefined && <span style={{ position: 'absolute', left: `${Math.min(100, (r.target / r.max) * 100)}%`, top: -3, width: 2, height: 14, background: INK, borderRadius: 1 }} />}
            </span>
            <span className="tnum" style={{ fontSize: 13.5, textAlign: 'right', fontWeight: r.act ? 600 : 400, display: 'inline-flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
              {(r.act || r.watch) && <span style={{ width: 7, height: 7, borderRadius: 2, background: r.act ? ACCENT : 'transparent', border: r.act ? 'none' : `1.5px solid ${ACCENT}` }} />}
              {r.text}
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

/* ---------- thin segmented bar with its legend ---------- */

export function SegBar({ parts, height = 8, legend = true }: { parts: { label: string; value: number; color: string }[]; height?: number; legend?: boolean }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div>
      <div style={{ display: 'flex', gap: 2, height, borderRadius: height / 2, overflow: 'hidden' }} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {parts.map((p) => (p.value > 0 ? <span key={p.label} title={`${p.label}: ${p.value.toLocaleString('en-US')} (${((p.value / total) * 100).toFixed(0)}%)`} style={{ flex: `${p.value} 0 0`, background: p.color, minWidth: 2 }} /> : null))}
      </div>
      {legend && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 7, fontSize: 12, color: INK2 }}>
          {parts.map((p) => (
            <span key={p.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: p.color }} />
              {p.label} <span className="tnum" style={{ color: INK }}>{p.value.toLocaleString('en-US')}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- columns by category (hour of day, day of week) ---------- */

export function Columns({ data, height = 120, format, highlight, target }: { data: { label: string; value: number }[]; height?: number; format: (n: number) => string; highlight?: number; target?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);
  const vals = data.map((d) => d.value).filter((v) => !Number.isNaN(v));
  const max = Math.max(...vals, target ?? 0) * 1.08 || 1;
  const m = { l: 6, r: 6, t: 16, b: 22 };
  const pw = w - m.l - m.r;
  const ph = height - m.t - m.b;
  const band = pw / data.length;
  const bw = Math.min(24, band - 4);
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }} onPointerLeave={() => setHover(null)}>
      <svg width={w} height={height} style={{ display: 'block' }} role="img" aria-label={data.map((d) => `${d.label} ${format(d.value)}`).join(', ')}>
        <line x1={m.l} x2={m.l + pw} y1={m.t + ph} y2={m.t + ph} stroke={VIZ.axis} />
        {target !== undefined && <line x1={m.l} x2={m.l + pw} y1={m.t + ph - (target / max) * ph} y2={m.t + ph - (target / max) * ph} stroke={INK} strokeDasharray="1 4" strokeLinecap="round" />}
        {data.map((d, i) => {
          const h = Number.isNaN(d.value) ? 0 : (d.value / max) * ph;
          const x = m.l + i * band + (band - bw) / 2;
          const on = highlight === i;
          return (
            <g key={d.label + i} onPointerEnter={() => setHover(i)}>
              <rect x={m.l + i * band} y={m.t} width={band} height={ph} fill="transparent" />
              {h > 0 && <path d={`M${x} ${m.t + ph}V${m.t + ph - h + Math.min(4, h)}a4 4 0 014-4h${bw - 8}a4 4 0 014 4V${m.t + ph}Z`} fill={on ? INK : VIZ.series1} opacity={hover === null || hover === i ? 1 : 0.55} />}
              {(on || hover === i) && !Number.isNaN(d.value) && (
                <text x={x + bw / 2} y={m.t + ph - h - 5} textAnchor="middle" className="tnum" fontSize={11.5} fill={INK} fontFamily={STYLE.font}>
                  {format(d.value)}
                </text>
              )}
              <text x={x + bw / 2} y={height - 6} textAnchor="middle" {...axisText} fill={on ? INK : INK2}>
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div style={{ fontSize: 13, color: INK2, padding: '18px 0' }}>{text}</div>;
}

/** A legend row: swatches mirror the mark (line for lines, block for fills). */
export function Legend({ items }: { items: { label: string; color: string; line?: boolean; dashed?: boolean }[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: INK2 }}>
      {items.map((i) => (
        <span key={i.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {i.line ? <span style={{ width: 14, borderTop: `2px ${i.dashed ? 'dashed' : 'solid'} ${i.color}` }} /> : <span style={{ width: 9, height: 9, borderRadius: 2, background: i.color }} />}
          {i.label}
        </span>
      ))}
    </div>
  );
}
