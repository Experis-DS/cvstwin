import { Html } from '@react-three/drei';
import type { Beacon } from '../twin/beacons';
import type { ZoneSnapshot } from '../data/metrics';
import { zoneById } from '../data/metrics';
import { STYLE, ACCENT } from '../style/tokens';

/** A leader line to a small card: what this mark is, its headline number and two that explain it. */
export function HoverCard({ beacon, snap }: { beacon: Beacon; snap: ZoneSnapshot }) {
  const headline = snap.metrics.find((m) => m.role === 'headline') ?? snap.metrics[0];
  const support = snap.metrics.filter((m) => m.role === 'support').slice(0, 2);
  const zone = zoneById(snap.zoneId);
  const L = 52;
  return (
    <Html position={beacon.position} zIndexRange={[50, 40]} style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'relative', width: 0, height: 0 }}>
        <svg width={L + 2} height={L + 2} style={{ position: 'absolute', left: 0, top: -L, overflow: 'visible' }}>
          <line x1={0} y1={L} x2={L} y2={2} stroke={STYLE.lineEmphasis} strokeWidth={1} />
        </svg>
        <div className="float" style={{ position: 'absolute', left: L, top: -L - 14, minWidth: 210, padding: '10px 13px 11px', fontFamily: STYLE.font, color: STYLE.text, whiteSpace: 'nowrap' }}>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>{beacon.kind === 'zone' ? zone?.name ?? beacon.label : `${zone?.short ?? ''} · ${beacon.label}`}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 2 }}>
            {headline.severity >= 0.5 && <span style={{ width: 8, height: 8, borderRadius: 2, background: ACCENT, alignSelf: 'center' }} />}
            <span className="pnum" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {headline.display}
            </span>
            <span style={{ fontSize: 12.5, color: STYLE.textMuted }}>{headline.label}</span>
          </div>
          {support.length > 0 && (
            <div className="rule tnum" style={{ marginTop: 8, paddingTop: 7, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {support.map((m) => (
                <div key={m.id}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{m.display}</div>
                  <div style={{ fontSize: 11.5, color: STYLE.textMuted }}>{m.label}</div>
                </div>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11.5, color: STYLE.textFaint, marginTop: 7 }}>Click to open</div>
        </div>
      </div>
    </Html>
  );
}
