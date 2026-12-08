import { Html } from '@react-three/drei';
import type { Beacon } from '../twin/beacons';
import type { ZoneSnapshot } from '../data/metrics';
import { zoneById } from '../data/metrics';
import { useApp } from '../state/store';
import { STYLE, ACCENT } from '../style/tokens';

/**
 * Metrics in place: a compact label pinned to every zone beacon inside the
 * twin — zone, headline value, and an accent square when it is off target.
 * Fixture beacons label themselves with what is off plan. The focused zone
 * and the hovered beacon hand over to the drawer and the hover card.
 */
export function BeaconLabels({ beacons, snaps }: { beacons: Beacon[]; snaps: Record<string, ZoneSnapshot> }) {
  const on = useApp((s) => s.labelsOn);
  const zoneId = useApp((s) => s.zoneId);
  const hover = useApp((s) => s.hoverBeacon);
  if (!on) return null;
  return (
    <>
      {beacons.map((b) => {
        if (b.id === hover) return null;
        const snap = snaps[b.zoneId];
        if (!snap) return null;
        const zone = zoneById(b.zoneId);
        const head = snap.metrics.find((m) => m.role === 'headline') ?? snap.metrics[0];
        const isZone = b.kind === 'zone';
        // Inside a focused zone the drawer has the numbers; keep only that zone's fixture labels.
        if (zoneId && isZone) return null;
        if (zoneId && b.zoneId !== zoneId) return null;
        if (!zoneId && !isZone && b.urgency < 0.7) return null; // calm fixture detail waits for the zone
        const flag = isZone ? head.severity >= 0.5 : b.urgency >= 0.6;
        return (
          <Html key={b.id} position={[b.position.x, b.position.y + (isZone ? 0.9 : 0.55), b.position.z]} center zIndexRange={[18, 10]} style={{ pointerEvents: 'none' }}>
            <div style={{ transform: 'translateY(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', fontFamily: STYLE.font, whiteSpace: 'nowrap' }}>
              <div className="tnum" style={{ background: 'rgba(255,255,255,0.94)', border: `1px solid ${flag ? ACCENT : STYLE.rule}`, borderRadius: 999, boxShadow: STYLE.shadowSm, padding: isZone ? '3px 10px 3px 9px' : '2px 9px', fontSize: isZone ? 12.5 : 11.5, color: STYLE.text, display: 'flex', alignItems: 'center', gap: 6, lineHeight: 1.3 }}>
                {flag && <span style={{ width: 7, height: 7, borderRadius: 2, background: ACCENT, display: 'inline-block' }} />}
                {isZone ? (
                  <>
                    <span style={{ color: STYLE.textMuted }}>{zone.short}</span>
                    <span style={{ fontWeight: 600 }}>{head.display}</span>
                  </>
                ) : (
                  <span>{b.label}</span>
                )}
              </div>
              <div style={{ width: 1, height: isZone ? 10 : 7, background: STYLE.lineStructure }} />
            </div>
          </Html>
        );
      })}
    </>
  );
}
