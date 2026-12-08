import { useEffect, useMemo, useState } from 'react';
import type { StoreConfig } from '../config/types';
import { useApp } from '../state/store';
import { OPEN_HOUR, fmtHour } from '../data/metrics';
import { useVision, frameKey, feedUrl, VISION, type Frame } from '../vision/frames';
import { STYLE, ACCENT } from '../style/tokens';
import catalog from '../config/catalog.json';

/**
 * The store's vision system for one case, bay, queue or floor spot: the
 * live frame, the hourly index behind it, and the detector's boxes. Frames
 * are rendered from the twin (see twin/VisionCapture) unless a real feed is
 * configured in catalog.json.
 */
export function VisionPanel({ store, zoneId, index, hour, compact = false, onFrame }: { store: StoreConfig; zoneId: string; index: number; hour: number; compact?: boolean; onFrame?: (f: Frame | undefined) => void }) {
  const frames = useVision((s) => s.frames);
  const request = useVision((s) => s.request);
  const [pick, setPick] = useState<number | 'live'>('live');
  const [boxes, setBoxes] = useState(true);
  const liveKey = frameKey(store.id, zoneId, index, hour, true);
  const hours = useMemo(() => Array.from({ length: Math.max(0, Math.min(8, Math.floor(hour) - OPEN_HOUR + 1)) }, (_, i) => Math.floor(hour) - i).reverse(), [hour]);

  // Live frame now and every few seconds while this view is open; the index once per hour bucket.
  useEffect(() => {
    setPick('live');
    const ask = () => request({ key: liveKey, storeId: store.id, zoneId, index, hour: useApp.getState().hour, live: true });
    ask();
    const id = setInterval(ask, 6000);
    return () => clearInterval(id);
  }, [liveKey, request, store.id, zoneId, index]);
  useEffect(() => {
    if (compact) return;
    for (const h of hours) request({ key: frameKey(store.id, zoneId, index, h, false), storeId: store.id, zoneId, index, hour: h, live: false });
  }, [compact, hours, request, store.id, zoneId, index]);

  const shownKey = pick === 'live' ? liveKey : frameKey(store.id, zoneId, index, pick, false);
  const frame: Frame | undefined = frames[shownKey] ?? frames[liveKey];
  useEffect(() => onFrame?.(frame), [frame, onFrame]);
  const src = frame ? feedUrl(frame, store.id) ?? frame.url : null;
  const dets = frame?.detections ?? [];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6, gap: 8 }}>
        <div className="cap tnum">{frame ? `${frame.camera} · preset ${frame.preset}` : 'Connecting to camera'}</div>
        <div style={{ display: 'flex', gap: 12 }}>
          <button onClick={() => setBoxes((v) => !v)} className="linkish" style={{ fontSize: 12.5 }}>
            {boxes ? 'Hide detections' : 'Show detections'}
          </button>
          {pick !== 'live' && (
            <button onClick={() => setPick('live')} className="linkish" style={{ fontSize: 12.5 }}>
              Back to live
            </button>
          )}
        </div>
      </div>

      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', background: '#2a2b2d', borderRadius: 8, overflow: 'hidden' }}>
        {src ? <img src={src} alt={`${frame!.camera} ${frame!.preset} ${frame!.stamp}`} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} /> : <div className="tnum" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>Fetching frame…</div>}
        {boxes &&
          frame &&
          dets.map((d, i) => {
            const act = d.tone === 'act';
            // Labels sit above their box, or inside it when the box touches the top of the frame; alternate so neighbours don't stack.
            const above = d.y > 0.09 && i % 2 === 0;
            return (
              <div key={d.id} title={`${d.label}${d.detail ? ` · ${d.detail}` : ''} · ${(d.confidence * 100).toFixed(0)}%`} style={{ position: 'absolute', left: `${Math.max(0, d.x) * 100}%`, top: `${Math.max(0, d.y) * 100}%`, width: `${Math.min(1 - Math.max(0, d.x), d.w) * 100}%`, height: `${Math.min(1 - Math.max(0, d.y), d.h) * 100}%`, border: `1.5px ${act ? 'solid' : 'dashed'} ${act ? ACCENT : '#fff'}`, borderRadius: 3, boxShadow: '0 0 0 1px rgba(0,0,0,0.35)' }}>
                {(act || dets.length <= 3) && (
                  <span className="tnum" style={{ position: 'absolute', left: -1.5, ...(above ? { bottom: '100%' } : { top: '100%' }), background: act ? ACCENT : 'rgba(20,20,22,0.82)', color: '#fff', fontSize: 10.5, padding: '1px 5px', whiteSpace: 'nowrap', borderRadius: 2 }}>
                    {d.label}
                  </span>
                )}
              </div>
            );
          })}
      </div>

      <div className="tnum" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: STYLE.textMuted, marginTop: 5 }}>
        <span>{frame ? frame.stamp : '—'}</span>
        <span>
          {pick === 'live' ? 'Live, refreshes every 6 s' : `Index ${fmtHour(pick)}`} · {dets.filter((d) => d.tone === 'act').length} flagged
        </span>
      </div>

      {!compact && hours.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${hours.length}, 1fr)`, gap: 4, marginTop: 10 }}>
          {hours.map((h) => {
            const f = frames[frameKey(store.id, zoneId, index, h, false)];
            const on = pick === h;
            return (
              <button key={h} onClick={() => setPick(h)} title={f ? f.stamp : `${fmtHour(h)} · fetching`} style={{ position: 'relative', padding: 0, border: `1.5px solid ${on ? ACCENT : 'transparent'}`, borderRadius: 5, background: '#2a2b2d', aspectRatio: '16 / 9', overflow: 'hidden' }}>
                {f && <img src={feedUrl(f, store.id) ?? f.url} alt="" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', opacity: on ? 1 : 0.85 }} />}
                <span className="tnum" style={{ position: 'absolute', left: 3, bottom: 1, fontSize: 9.5, color: '#fff', textShadow: '0 1px 1px rgba(0,0,0,0.7)' }}>{fmtHour(h).replace(':00', '')}</span>
                {f && f.detections.some((d) => d.tone === 'act') && <span style={{ position: 'absolute', right: 3, top: 3, width: 6, height: 6, borderRadius: 2, background: ACCENT }} />}
              </button>
            );
          })}
        </div>
      )}

      {!compact && dets.length > 0 && (
        <ul style={{ marginTop: 10 }}>
          {dets.slice(0, 6).map((d) => (
            <li key={d.id} className="tnum" style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '5px 0', borderTop: `1px solid ${STYLE.rule}`, fontSize: 13 }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: d.tone === 'act' ? ACCENT : STYLE.ruleStrong, flex: 'none', alignSelf: 'center' }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                {d.label}
                {d.detail && <span style={{ color: STYLE.textMuted }}> · {d.detail}</span>}
              </span>
              <span style={{ color: STYLE.textMuted }}>{(d.confidence * 100).toFixed(0)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What can feed the twin: the camera families a store may already have. */
export function VisionSources({ active }: { active?: string }) {
  const sources = (catalog.vision as { sources: string[] }).sources;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="cap" style={{ marginBottom: 6 }}>{VISION.label} reads from</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {sources.map((s) => {
          const on = active && s.toLowerCase().startsWith(active.toLowerCase().split(' ')[0]);
          return (
            <span key={s} style={{ fontSize: 12.5, padding: '3px 10px', borderRadius: 999, border: `1px solid ${on ? STYLE.text : STYLE.rule}`, color: on ? STYLE.text : STYLE.textMuted, fontWeight: on ? 600 : 400 }}>
              {s}
            </span>
          );
        })}
      </div>
      <div style={{ fontSize: 12, color: STYLE.textFaint, marginTop: 6, lineHeight: 1.4 }}>In this demonstration every frame is rendered from the twin. Point the feed at a store's cameras and the same panel shows theirs.</div>
    </div>
  );
}
