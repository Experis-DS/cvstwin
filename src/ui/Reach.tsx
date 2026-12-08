import { useEffect, useMemo, useState } from 'react';
import { useApp, inboxFor, type ActivityItem, type Channel, type ReachContext } from '../state/store';
import { STYLE, ACCENT } from '../style/tokens';
import { Avatar, Icon, PRESENCE_DOT, Segmented, type IconName } from './kit';
import { personFor, type Person, type PersonRole } from '../data/people';
import { roleById, can } from '../data/roles';
import { storeById } from '../data/stores';
import { fmtHour, zoneById } from '../data/metrics';
import { KPI_META, type KpiArea, type KpiId } from '../data/rollup';
import type { StoreConfig } from '../config/types';

/**
 * Reach: every issue has an owner, and every owner is one click away. A
 * person chip opens a composer that already knows what you were looking at
 * — the store, the zone, the number, the camera frame — and whatever is
 * sent lands in the activity feed, where the recipient's seat finds it.
 */

const CHANNEL_ICON: Record<Channel, IconName> = { Teams: 'chat', Call: 'phone', Email: 'mail', Task: 'task', Handheld: 'radio', Visit: 'calendar' };
const SEND_LABEL: Record<Channel, string> = { Teams: 'Send message', Call: 'Log call', Email: 'Send email', Task: 'Assign task', Handheld: 'Page now', Visit: 'Schedule visit' };

/** Who at headquarters owns a KPI's area. */
export function ownerOfArea(area: KpiArea): Person {
  switch (area) {
    case 'Locked cases':
      return personFor('assetProtection', null, { district: 'Headquarters · Asset protection' });
    case 'Wait times':
      return personFor('pharmacyOps');
    case 'Traffic':
      return personFor('insightsLead');
    case 'Store conditions':
      return personFor('facilities');
    default:
      return personFor('merchLead');
  }
}

/** The people worth showing next to a KPI: the nearest owner first. */
export function ownersFor(kpi: KpiId, store?: StoreConfig | null): Person[] {
  const meta = KPI_META[kpi];
  const hq = ownerOfArea(meta.area);
  if (!store) return [hq];
  const local = kpi === 'waitRx' || kpi === 'waitDrive' ? personFor('pharmacyManager', store) : personFor('storeManager', store);
  return [local, personFor('districtLeader', store), hq];
}

export function PersonChip({ person, context, compact = false, channel }: { person: Person; context: ReachContext; compact?: boolean; channel?: Channel }) {
  const openReach = useApp((s) => s.openReach);
  return (
    <button onClick={() => openReach({ person, context, channel })} title={`Contact ${person.name}, ${person.title}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: compact ? '2px 9px 2px 2px' : '4px 11px 4px 4px', border: `1px solid ${STYLE.rule}`, borderRadius: 999, background: STYLE.surface, textAlign: 'left', maxWidth: '100%' }} onMouseEnter={(e) => (e.currentTarget.style.borderColor = STYLE.text)} onMouseLeave={(e) => (e.currentTarget.style.borderColor = STYLE.rule)}>
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <Avatar person={person} size={compact ? 22 : 28} />
        <span style={{ position: 'absolute', right: -1, bottom: -1, width: 8, height: 8, borderRadius: '50%', background: PRESENCE_DOT[person.presence], border: `1.5px solid ${STYLE.surface}` }} />
      </span>
      <span style={{ minWidth: 0, lineHeight: 1.2 }}>
        <span style={{ display: 'block', fontSize: compact ? 12.5 : 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{person.name}</span>
        {!compact && <span style={{ display: 'block', fontSize: 11.5, color: STYLE.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{person.title}</span>}
      </span>
      <Icon name="chat" size={compact ? 13 : 14} color={STYLE.textMuted} />
    </button>
  );
}

const FLOOR_ROLES: PersonRole[] = ['storeManager', 'shiftSupervisor', 'frontColleague', 'pharmacyManager'];

export function ReachComposer() {
  const reach = useApp((s) => s.reach);
  const close = useApp((s) => s.closeReach);
  const send = useApp((s) => s.send);
  const roleId = useApp((s) => s.role);
  const hour = useApp((s) => s.hour);
  const flyIn = useApp((s) => s.flyIn);
  const channels = useMemo<Channel[]>(() => {
    if (!reach) return [];
    const floor = FLOOR_ROLES.includes(reach.person.role);
    const list: Channel[] = [];
    if (floor && can(roleId, 'dispatch')) list.push('Handheld');
    list.push('Teams', 'Call', 'Email');
    if (can(roleId, 'assignTask') && (floor || reach.person.role === 'fieldMerch')) list.push('Task');
    if (can(roleId, 'scheduleVisit') && (floor || reach.person.role === 'districtLeader')) list.push('Visit');
    return list;
  }, [reach, roleId]);
  const [channel, setChannel] = useState<Channel>('Teams');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [due, setDue] = useState('Today, within the hour');
  const [attach, setAttach] = useState(true);

  useEffect(() => {
    if (!reach) return;
    const first = reach.channel && channels.includes(reach.channel) ? reach.channel : channels[0];
    setChannel(first);
    setSubject(reach.context.subject);
    setBody(reach.context.body);
    setAttach(true);
    setDue(first === 'Visit' ? 'Tomorrow, 9:00am' : 'Today, within the hour');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reach]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    if (reach) window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [reach, close]);

  if (!reach) return null;
  const { person, context } = reach;
  const me = roleById(roleId).persona;
  const store = context.storeId ? storeById(context.storeId) : null;
  const short = channel === 'Handheld';
  const dueOptions = channel === 'Visit' ? ['Tomorrow, 9:00am', 'Thursday, 2:00pm', 'Next Monday, 10:00am'] : ['Today, within the hour', 'Today, before close', 'Tomorrow, before open'];
  const text = short ? body.split('\n')[0].slice(0, 140) : body;
  const mailto = `mailto:${person.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div role="dialog" aria-modal aria-label={`Contact ${person.name}`} style={{ position: 'fixed', inset: 0, zIndex: 110, background: 'rgba(28,28,30,0.28)', display: 'grid', placeItems: 'center' }} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="float rise" style={{ width: 520, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
        <header style={{ display: 'flex', gap: 12, padding: '16px 18px 12px', alignItems: 'center' }}>
          <Avatar person={person} size={44} ring />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{person.name}</div>
            <div style={{ fontSize: 13, color: STYLE.textMuted }}>
              {person.title} · {person.scope}
            </div>
            <div style={{ fontSize: 12.5, color: STYLE.textMuted, display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: PRESENCE_DOT[person.presence] }} />
              {person.presence} · {fmtHour(hour)} {person.tz} · <span className="tnum">{person.phone}</span>
            </div>
          </div>
          <button className="btn ghost sm" onClick={close} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </header>

        <div style={{ padding: '0 18px' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {channels.map((c) => (
              <button key={c} className={`chip ${channel === c ? 'on' : ''}`} onClick={() => setChannel(c)} aria-pressed={channel === c}>
                <Icon name={CHANNEL_ICON[c]} size={14} />
                {c === 'Handheld' ? 'Page handheld' : c === 'Task' ? 'Assign task' : c === 'Visit' ? 'Schedule visit' : c}
              </button>
            ))}
          </div>

          {(store || context.kpi || context.zoneId) && (
            <div style={{ marginTop: 12, padding: '8px 10px', background: STYLE.plane, borderRadius: 8, fontSize: 12.5, color: STYLE.textMuted, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Icon name="pin" size={14} />
              <span>
                About {[store ? `${store.name} #${store.number}` : null, context.zoneId ? zoneById(context.zoneId)?.name : null, context.kpi ? KPI_META[context.kpi].label : null].filter(Boolean).join(' · ')}
              </span>
              {store && (
                <button className="linkish" style={{ marginLeft: 'auto', fontSize: 12.5 }} onClick={() => { close(); flyIn(store.id, context.zoneId ? { zoneId: context.zoneId } : undefined); }}>
                  Open in the twin
                </button>
              )}
            </div>
          )}

          {(channel === 'Email' || channel === 'Task' || channel === 'Visit') && (
            <label style={{ display: 'block', marginTop: 12 }}>
              <span className="cap">{channel === 'Email' ? 'Subject' : channel === 'Task' ? 'Task' : 'Purpose of the visit'}</span>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, height: 36, padding: '0 10px', border: `1px solid ${STYLE.ruleStrong}`, borderRadius: 8, fontSize: 14, background: STYLE.surface }} />
            </label>
          )}
          {(channel === 'Task' || channel === 'Visit') && (
            <div style={{ marginTop: 12 }}>
              <span className="cap">{channel === 'Task' ? 'Due' : 'When'}</span>
              <div style={{ marginTop: 4 }}>
                <Segmented size="sm" value={due} options={dueOptions.map((d) => ({ id: d, label: d }))} onChange={setDue} />
              </div>
            </div>
          )}
          <label style={{ display: 'block', marginTop: 12 }}>
            <span className="cap">{channel === 'Call' ? 'Talking points (logged with the call)' : channel === 'Handheld' ? 'Page (one line, read aloud on the handheld)' : 'Message'}</span>
            <textarea value={text} onChange={(e) => setBody(e.target.value)} rows={short ? 2 : 6} style={{ display: 'block', width: '100%', marginTop: 4, padding: '9px 10px', border: `1px solid ${STYLE.ruleStrong}`, borderRadius: 8, fontSize: 14, lineHeight: 1.45, resize: 'vertical', background: STYLE.surface }} />
          </label>
          {context.attach && !short && channel !== 'Call' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13 }}>
              <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} style={{ accentColor: ACCENT, width: 15, height: 15 }} />
              <Icon name="camera" size={14} color={STYLE.textMuted} />
              Attach {context.attach}
            </label>
          )}
        </div>

        <footer style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '14px 18px 16px', marginTop: 4 }}>
          <span style={{ fontSize: 12, color: STYLE.textFaint }}>
            From {me.name}, {me.title}
          </span>
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8 }}>
            {channel === 'Email' && (
              <a className="btn" href={mailto}>
                Open in mail app
              </a>
            )}
            {channel === 'Call' && (
              <a className="btn" href={`tel:${person.phone.replace(/[^0-9]/g, '')}`}>
                <Icon name="phone" size={14} />
                Call {person.phone}
              </a>
            )}
            <button className="btn primary" disabled={!text.trim()} onClick={() => send({ to: person, channel, subject: subject || context.subject, body: text, storeId: context.storeId, zoneId: context.zoneId, kpi: context.kpi, attach: attach && !short && channel !== 'Call' ? context.attach : undefined, due: channel === 'Task' || channel === 'Visit' ? due : undefined })}>
              <Icon name={CHANNEL_ICON[channel]} size={14} color="#fff" />
              {SEND_LABEL[channel]}
            </button>
          </span>
        </footer>
      </div>
    </div>
  );
}

/* ---------- activity feed ---------- */

type Box = 'inbox' | 'sent' | 'all';

function ActivityRow({ item, mine }: { item: ActivityItem; mine: boolean }) {
  const flyIn = useApp((s) => s.flyIn);
  const toggle = useApp((s) => s.toggleActivity);
  const setStatus = useApp((s) => s.setActivityStatus);
  const openReach = useApp((s) => s.openReach);
  const store = item.storeId ? storeById(item.storeId) : null;
  return (
    <li style={{ padding: '12px 0', borderBottom: `1px solid ${STYLE.rule}` }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <span style={{ width: 30, height: 30, borderRadius: 8, background: STYLE.plane, display: 'grid', placeItems: 'center', flex: 'none' }}>
          <Icon name={CHANNEL_ICON[item.channel]} size={15} color={STYLE.textMuted} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ color: STYLE.text, fontWeight: 600 }}>{item.from.name}</span>
            <span>to {item.to.name}</span>
            <span className="tnum" style={{ marginLeft: 'auto' }}>{fmtHour(item.hour)}</span>
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{item.subject}</div>
          <div style={{ fontSize: 13.5, color: STYLE.text, marginTop: 2, lineHeight: 1.4 }}>{item.body}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: item.status === 'Done' ? STYLE.textMuted : STYLE.text }}>
              {item.status === 'Done' ? <Icon name="check" size={13} /> : <span style={{ width: 7, height: 7, borderRadius: '50%', background: item.status === 'Sent' ? ACCENT : STYLE.ruleStrong }} />}
              {item.status === 'Sent' ? (mine ? 'New' : 'Delivered') : item.status}
              {item.due ? ` · due ${item.due}` : ''}
            </span>
            {item.attach && <span style={{ color: STYLE.textMuted }}>· {item.attach}</span>}
            <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
              {store && (
                <button className="btn sm" onClick={() => { toggle(false); flyIn(store.id, item.zoneId ? { zoneId: item.zoneId } : undefined); }}>
                  <Icon name="cube" size={13} />
                  Open in twin
                </button>
              )}
              {mine && (
                <button className="btn sm" onClick={() => openReach({ person: item.from, context: { storeId: item.storeId, zoneId: item.zoneId, kpi: item.kpi, subject: `Re: ${item.subject}`, body: '' } })}>
                  Reply
                </button>
              )}
              {mine && item.status !== 'Done' && (
                <button className="btn sm primary" onClick={() => setStatus(item.id, 'Done')}>
                  Mark done
                </button>
              )}
            </span>
          </div>
        </div>
      </div>
    </li>
  );
}

export function ActivityPanel() {
  const open = useApp((s) => s.activityOpen);
  const toggle = useApp((s) => s.toggleActivity);
  const activity = useApp((s) => s.activity);
  const roleId = useApp((s) => s.role);
  const [box, setBox] = useState<Box>('inbox');
  const role = roleById(roleId);
  const inbox = inboxFor(roleId, activity);
  const sent = activity.filter((a) => a.fromRole === roleId);
  useEffect(() => {
    setBox(inbox.length ? 'inbox' : sent.length ? 'sent' : 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleId, open]);
  if (!open) return null;
  const list = box === 'inbox' ? inbox : box === 'sent' ? sent : activity;
  return (
    <aside className="float rise" style={{ position: 'fixed', top: 64, right: 16, bottom: 14, width: 460, zIndex: 90, display: 'flex', flexDirection: 'column', overflow: 'hidden' }} aria-label="Activity">
      <header style={{ padding: '14px 16px 10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>Activity</div>
          <span style={{ fontSize: 12.5, color: STYLE.textMuted }}>
            {role.persona.name} · {role.label}
          </span>
          <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => toggle(false)} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div style={{ marginTop: 10 }}>
          <Segmented<Box>
            value={box}
            onChange={setBox}
            options={[
              { id: 'inbox', label: `For you · ${inbox.length}` },
              { id: 'sent', label: `Sent · ${sent.length}` },
              { id: 'all', label: `Everyone · ${activity.length}` },
            ]}
          />
        </div>
      </header>
      <ul className="scroll" style={{ flex: 1, padding: '0 16px 12px' }}>
        {list.length === 0 && <li style={{ fontSize: 13.5, color: STYLE.textMuted, padding: '18px 0' }}>{box === 'inbox' ? 'Nothing waiting on you. Messages and tasks sent to this seat from any other seat arrive here.' : 'Nothing sent from this seat yet. Open any person chip to message, call or assign.'}</li>}
        {list.map((item) => (
          <ActivityRow key={item.id} item={item} mine={box === 'inbox' || inbox.includes(item)} />
        ))}
      </ul>
    </aside>
  );
}
