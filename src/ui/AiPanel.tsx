import { useMemo, useState } from 'react';
import type { StoreConfig } from '../config/types';
import type { Context, ZoneSnapshot } from '../data/metrics';
import { zonesFor, fmtHour } from '../data/metrics';
import { useApp } from '../state/store';
import { cacheKey, briefingRequest, templateBriefing, narrate, type Narrative } from '../ai/client';
import { useNarrative } from '../ai/useNarrative';
import { NarrativeBlock } from './NarrativeBlock';
import { STYLE } from '../style/tokens';
import { personFor } from '../data/people';
import { Icon, StatusMark } from './kit';
import { PersonChip } from './Reach';

/**
 * The store rail: what this store needs right now, in words and in order —
 * the briefing, the zones by urgency, the team on site, and a question box.
 * Everything streams live with a cache fallback; every number cited is on screen.
 */
export function AiPanel({ store, snaps, ctx }: { store: StoreConfig; snaps: Record<string, ZoneSnapshot>; ctx: Context }) {
  const open = useApp((s) => s.aiPanelOpen);
  const toggle = useApp((s) => s.toggleAiPanel);
  const zoneId = useApp((s) => s.zoneId);
  const focusZone = useApp((s) => s.focusZone);
  const setPage = useApp((s) => s.setPage);
  const key = cacheKey('briefing', store.id, null, ctx.scenarios, ctx.hour);
  const { narrative, regenerate } = useNarrative(key, () => ({ req: briefingRequest(store, snaps, ctx.hour, ctx.scenarios), fallback: templateBriefing(store, snaps) }));

  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<Narrative | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const ranked = useMemo(() => [...zonesFor(store)].filter((z) => snaps[z.id]).sort((a, b) => snaps[b.id].urgency - snaps[a.id].urgency), [store, snaps]);
  const team = [personFor('storeManager', store), personFor('pharmacyManager', store), personFor('shiftSupervisor', store), personFor('districtLeader', store)];

  const ask = (question: string) => {
    if (!question.trim()) return;
    setAsked(question);
    const req = briefingRequest(store, snaps, ctx.hour, ctx.scenarios, question);
    const fb: Narrative = { ...templateBriefing(store, snaps), narrative: `Against the current numbers: ${templateBriefing(store, snaps).narrative}` };
    const k = cacheKey('ask', store.id, null, ctx.scenarios, ctx.hour, question.trim().toLowerCase());
    setAnswer({ ...fb, narrative: '', streaming: true, source: 'live' });
    narrate(k, req, fb, (p) => setAnswer(p)).promise.then(setAnswer);
  };

  if (zoneId) return null; // the drawer owns the right edge while a zone is focused

  return (
    <aside className="card" style={{ position: 'fixed', top: 68, right: 16, width: 400, maxHeight: 'calc(100vh - 160px)', display: 'flex', flexDirection: 'column', zIndex: 25, transform: open ? 'none' : 'translateX(calc(100% - 46px))', transition: 'transform 420ms cubic-bezier(.4,0,.2,1)', boxShadow: STYLE.shadowSm }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: open ? `1px solid ${STYLE.rule}` : 'none', cursor: 'pointer' }} onClick={toggle} title="Store briefing (A)">
        <Icon name={open ? 'right' : 'info'} size={16} color={STYLE.textMuted} />
        <span style={{ fontSize: 15, fontWeight: 600 }}>This store right now</span>
        <span className="tnum" style={{ marginLeft: 'auto', color: STYLE.textMuted, fontSize: 12.5 }}>{fmtHour(ctx.hour)}</span>
      </header>
      {open && (
        <div className="scroll" style={{ padding: '14px 14px 16px' }}>
          <NarrativeBlock n={narrative} onRegenerate={regenerate} />

          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginTop: 18, marginBottom: 2 }}>Where to look first</h3>
          <ul>
            {ranked.slice(0, 6).map((z) => {
              const s = snaps[z.id];
              const head = s.metrics.find((m) => m.role === 'headline') ?? s.metrics[0];
              return (
                <li key={z.id} style={{ borderTop: `1px solid ${STYLE.rule}` }}>
                  <button onClick={() => focusZone(z.id)} style={{ display: 'grid', gridTemplateColumns: '14px 1fr auto', gap: 8, alignItems: 'center', width: '100%', padding: '8px 0', border: 'none', background: 'none', textAlign: 'left' }} title={`${z.name} (${z.hotkey})`}>
                    <StatusMark status={s.urgency >= 0.55 ? 'act' : s.urgency > 0.2 ? 'watch' : 'good'} />
                    <span style={{ fontSize: 14 }}>
                      {z.name}
                      <span style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>{head.label}</span>
                    </span>
                    <span className="tnum" style={{ fontSize: 14, fontWeight: 600 }}>{head.display}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginTop: 16, marginBottom: 8 }}>Who to reach</h3>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {team.map((p) => (
              <PersonChip key={p.id} compact person={p} context={{ storeId: store.id, subject: `${store.name} at ${fmtHour(ctx.hour)}`, body: `${narrative?.narrative ?? templateBriefing(store, snaps).narrative}\n\nWhat do you need?`, attach: 'store briefing' }} />
            ))}
          </div>

          <h3 style={{ fontSize: 13.5, fontWeight: 600, marginTop: 18, marginBottom: 6 }}>Ask about this store</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(q);
            }}
            style={{ display: 'flex', gap: 6 }}
          >
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Why are shoppers leaving the locked cases?" aria-label="Question about this store" style={{ flex: 1, minWidth: 0, fontSize: 14, height: 34, padding: '0 10px', border: `1px solid ${STYLE.ruleStrong}`, borderRadius: 8, background: STYLE.surface }} />
            <button type="submit" className="btn primary">
              Ask
            </button>
          </form>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {['What should the evening shift fix first?', 'Where are we losing sales right now?', 'Is the pharmacy line normal for a weekday?'].map((s) => (
              <button key={s} className="chip" onClick={() => { setQ(s); ask(s); }} style={{ height: 'auto', padding: '4px 10px', whiteSpace: 'normal', textAlign: 'left', fontSize: 12.5 }}>
                {s}
              </button>
            ))}
          </div>
          {asked && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginBottom: 6 }}>“{asked}”</div>
              <NarrativeBlock n={answer} compact />
            </div>
          )}
          <button className="btn sm" style={{ marginTop: 16 }} onClick={() => setPage('dashboard')}>
            <Icon name="chart" size={13} />
            Open the dashboard
          </button>
        </div>
      )}
    </aside>
  );
}
