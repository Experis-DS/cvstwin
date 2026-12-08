import type { Narrative } from '../ai/client';
import { STYLE, ACCENT } from '../style/tokens';

/** Narrative + confidence + signals + provenance badge. Shared by drawer and AI panel. */
export function NarrativeBlock({ n, onRegenerate, compact = false }: { n: Narrative | null; onRegenerate?: () => void; compact?: boolean }) {
  if (!n) return <div style={{ color: STYLE.textMuted, fontSize: 13 }}>Preparing narrative…</div>;
  const badge = n.streaming ? 'Writing' : n.source === 'live' ? 'Written live' : n.source === 'cached' ? 'From cache' : 'From the playbook';
  return (
    <div>
      <p style={{ fontSize: compact ? 13.5 : 14.5, lineHeight: 1.5, margin: 0, minHeight: compact ? 40 : 60 }}>
        {n.narrative}
        {n.streaming && <span style={{ display: 'inline-block', width: 6, height: 12, background: ACCENT, marginLeft: 3, verticalAlign: 'text-bottom', animation: 'blink 1s steps(2) infinite' }} />}
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        <Badge text={badge} live={n.source === 'live' && !n.streaming} />
        <span className="tnum" style={{ fontSize: 12, color: STYLE.textMuted }}>
          confidence {Math.round(n.confidence * 100)}%
        </span>
        {n.model && !compact && <span style={{ fontSize: 11, color: STYLE.textMuted }}>{n.model}</span>}
        {onRegenerate && !n.streaming && (
          <button onClick={onRegenerate} className="linkish" style={{ marginLeft: 'auto', fontSize: 12, color: STYLE.textMuted }}>
            Rewrite
          </button>
        )}
      </div>
      {n.signals?.length > 0 && (
        <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {n.signals.map((s) => (
            <span key={s} style={{ fontSize: 12, border: `1px solid ${STYLE.rule}`, borderRadius: 999, padding: '2px 9px', color: STYLE.textMuted }}>
              {s}
            </span>
          ))}
        </div>
      )}
      <style>{`@keyframes blink { 50% { opacity: 0; } }`}</style>
    </div>
  );
}

export function Badge({ text, live }: { text: string; live?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: STYLE.textMuted }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: live ? ACCENT : STYLE.textFaint, display: 'inline-block' }} />
      {text}
    </span>
  );
}
