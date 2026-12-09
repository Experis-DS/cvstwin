import { useEffect, useState } from 'react';
import catalog from '../config/catalog.json';
import { versionLabel, buildLabel } from '../version';
import { goNational, goRegion, goState, goMetro, zoomStep } from '../map/nav';
import { STATES, METROS } from '../map/places';
import { useApp, inboxFor, type Page } from '../state/store';
import { storeById, describeStore, AREAS, LAYOUTS, FEATURES, filterCount, ESTATE_TOTAL } from '../data/stores';
import { SCENARIOS, fmtHour, OPEN_HOUR, CLOSE_HOUR, zonesFor } from '../data/metrics';
import { OVERLAYS, type OverlayKey } from '../data/world';
import { ROLES, roleById, PERMISSION_LABEL, type RoleId } from '../data/roles';
import { STYLE, ACCENT } from '../style/tokens';
import { TOUR, runTourStep } from '../presenter/tour';
import { Avatar, Icon, useDismiss, fmtInt } from './kit';
import { useScope } from '../scene/useWorldData';

/** Map ladder: national › region › state › city. Each crumb is a rung you can climb back to. */
function MapCrumbs() {
  const place = useApp((s) => s.mapPlace);
  const crumbs: { label: string; go: () => void }[] = [];
  if (place.region) crumbs.push({ label: place.region, go: () => goRegion(place.region!) });
  if (place.state) crumbs.push({ label: place.state, go: () => { const st = STATES.find((x) => x.name === place.state); if (st) goState(st); } });
  if (place.market) crumbs.push({ label: place.market, go: () => { const m = METROS.find((x) => x.name === place.market); if (m) goMetro(m); } });
  return (
    <>
      {crumbs.map((c, i) => (
        <span key={c.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
          <Icon name="right" size={13} color={STYLE.textFaint} />
          <button onClick={c.go} className="btn ghost sm" style={{ color: i === crumbs.length - 1 ? STYLE.text : STYLE.textMuted, padding: '0 6px' }}>
            {c.label}
          </button>
        </span>
      ))}
    </>
  );
}

/** Client and product as text — no logo asset. */
export function Wordmark() {
  // `client` in config/catalog.json brands the bar. Left empty, the product name stands alone.
  const client = catalog.client.trim();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }} title={`Build ${buildLabel}`}>
      {client && (
        <>
          <span style={{ width: 22, height: 22, borderRadius: 6, background: ACCENT, flex: 'none' }} />
          <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>{client}</span>
        </>
      )}
      {client ? <span className="hide-narrow" style={{ fontSize: 14.5, color: STYLE.textMuted, whiteSpace: 'nowrap' }}>{catalog.program}</span> : <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>{catalog.program}</span>}
      <span title={`Demonstration build ${versionLabel}. Every store, person and figure is synthetic.`} style={{ fontSize: 11.5, color: STYLE.textMuted, border: `1px solid ${STYLE.rule}`, borderRadius: 999, padding: '1px 8px', whiteSpace: 'nowrap' }}>
        Demo · synthetic data
      </span>
    </div>
  );
}

/** The collateral that goes with the tool, from config/catalog.json: files in public/downloads, or links that open in a new tab. */
function Downloads() {
  const say = useApp((s) => s.say);
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  if (!catalog.downloads.length) return null;
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn ghost" aria-label="Downloads" aria-haspopup="menu" aria-expanded={open} title="Downloads: the deck and the one-pager" onClick={() => setOpen((o) => !o)} style={{ height: 34, width: 38, padding: 0, justifyContent: 'center', color: open ? STYLE.text : STYLE.textMuted, background: open ? STYLE.plane : 'transparent' }}>
        <Icon name="download" size={17} />
      </button>
      {open && (
        <div className="float rise" role="menu" aria-label="Downloads" style={{ position: 'absolute', right: 0, top: 44, width: 280, padding: 6, zIndex: 80 }}>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted, padding: '4px 10px 6px' }}>Downloads</div>
          {catalog.downloads.map((d) => (
            <a
              key={d.href}
              role="menuitem"
              href={d.href}
              {...(d.download ? { download: true } : { target: '_blank', rel: 'noopener' })}
              onClick={() => {
                setOpen(false);
                if (d.download) say(`Downloading the ${d.label.replace(/ \(PDF\)$/, '').toLowerCase()}`);
              }}
              style={{ display: 'grid', gridTemplateColumns: '22px 1fr', gap: 10, alignItems: 'center', padding: '9px 10px', borderRadius: 9, textDecoration: 'none', color: STYLE.text }}
              onMouseEnter={(e) => (e.currentTarget.style.background = STYLE.plane)}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              onFocus={(e) => (e.currentTarget.style.background = STYLE.plane)}
              onBlur={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <Icon name={d.download ? 'download' : 'external'} size={16} color={STYLE.textMuted} />
              <span>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{d.label}</span>
                <span style={{ display: 'block', fontSize: 12, color: STYLE.textMuted }}>{d.note}</span>
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

const PAGES: { id: Page; label: string; icon: 'map' | 'chart' | 'reset' | 'flask'; hint: string }[] = [
  { id: 'twin', label: 'Stores', icon: 'map', hint: 'The map and every store behind it (M)' },
  { id: 'dashboard', label: 'Dashboard', icon: 'chart', hint: 'Every priority on one page, for the stores you are looking at (D)' },
  { id: 'resets', label: 'Resets & signage', icon: 'reset', hint: 'Resets, flips and sign packages against their due dates (B)' },
  { id: 'experiments', label: 'Tests', icon: 'flask', hint: 'Test versus control (X)' },
];

/** Move the map to where a seat's work is. */
/** The S key opens whichever signals menu is on screen. */
function useSignalsKey(setOpen: (f: (o: boolean) => boolean) => void) {
  useEffect(() => {
    const on = () => setOpen((o) => !o);
    window.addEventListener('twin:toggle-signals', on);
    return () => window.removeEventListener('twin:toggle-signals', on);
  }, [setOpen]);
}

export function goToScope(roleId: RoleId) {
  const r = roleById(roleId);
  if (r.scope.kind === 'district' && r.scope.district) {
    const market = r.scope.district.replace(/ D\d+$/, '');
    const m = METROS.find((x) => x.name === market);
    if (m) goMetro(m, 8);
  } else if (r.scope.kind === 'region' && r.scope.region) goRegion(r.scope.region);
  else goNational();
}

function RoleSwitcher() {
  const roleId = useApp((s) => s.role);
  const setRole = useApp((s) => s.setRole);
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const role = roleById(roleId);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} className="btn" style={{ height: 40, padding: '0 10px 0 6px', gap: 9, borderRadius: 10 }} title="Switch seat: see the tool as someone else in the company (V)">
        <Avatar person={role.persona} size={28} ring />
        <span style={{ textAlign: 'left', lineHeight: 1.15 }}>
          <span style={{ display: 'block', fontSize: 11.5, color: STYLE.textMuted, fontWeight: 400 }}>Viewing as</span>
          <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600 }}>{role.label}</span>
        </span>
        <Icon name="chevron" size={15} color={STYLE.textMuted} />
      </button>
      {open && (
        <div role="listbox" className="float rise" style={{ position: 'absolute', right: 0, top: 46, width: 420, padding: 6, zIndex: 80, maxHeight: 'calc(100vh - 80px)', overflowY: 'auto' }}>
          <div style={{ padding: '8px 10px 6px', fontSize: 12.5, color: STYLE.textMuted }}>Same tool, eight seats. A seat changes which stores you open on, which numbers lead, and what you can do from here.</div>
          {ROLES.map((r) => {
            const on = r.id === roleId;
            return (
              <button
                key={r.id}
                role="option"
                aria-selected={on}
                onClick={() => {
                  setRole(r.id);
                  goToScope(r.id);
                  setOpen(false);
                }}
                style={{ display: 'grid', gridTemplateColumns: '34px 1fr auto', gap: 10, alignItems: 'start', width: '100%', textAlign: 'left', padding: '9px 10px', border: 'none', borderRadius: 9, background: on ? STYLE.plane : 'transparent' }}
                onMouseEnter={(e) => (e.currentTarget.style.background = STYLE.plane)}
                onMouseLeave={(e) => (e.currentTarget.style.background = on ? STYLE.plane : 'transparent')}
              >
                <Avatar person={r.persona} size={32} ring={on} />
                <span>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>
                    {r.label} <span style={{ fontWeight: 400, color: STYLE.textMuted }}>· {r.scope.label}</span>
                  </span>
                  <span style={{ display: 'block', fontSize: 12.5, color: STYLE.textMuted, marginTop: 1 }}>{r.blurb}</span>
                  <span style={{ display: 'block', fontSize: 11.5, color: STYLE.textFaint, marginTop: 3 }}>{r.can.map((p) => PERMISSION_LABEL[p]).join(' · ')}</span>
                </span>
                {on && <Icon name="check" size={16} color={ACCENT} style={{ marginTop: 6 }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const view = useApp((s) => s.view);
  const page = useApp((s) => s.page);
  const storeId = useApp((s) => s.storeId);
  const activity = useApp((s) => s.activity);
  const roleId = useApp((s) => s.role);
  const activityOpen = useApp((s) => s.activityOpen);
  const hud = useApp((s) => s.presenterHud);
  const a = useApp();
  const store = storeId && view !== 'nation' ? storeById(storeId) : null;
  const inbox = inboxFor(roleId, activity).filter((x) => x.status !== 'Done').length;
  return (
    <header style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 56, display: 'flex', alignItems: 'center', gap: 18, padding: '0 16px', borderBottom: `1px solid ${STYLE.rule}`, background: STYLE.surface, zIndex: 60 }}>
      <Wordmark />
      <nav style={{ display: 'flex', gap: 2, alignItems: 'center', marginLeft: 6, flex: '1 1 0', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap' }} aria-label="Pages">
        {PAGES.map((p) => {
          const on = page === p.id;
          return (
            <button
              key={p.id}
              title={p.hint}
              onClick={() => {
                a.setPage(p.id);
                if (p.id === 'twin' && page === 'twin') {
                  a.goNation();
                  goNational();
                }
              }}
              className="btn ghost"
              style={{ color: on ? STYLE.text : STYLE.textMuted, fontWeight: on ? 600 : 500, background: on ? STYLE.plane : 'transparent', height: 34, flexShrink: 0 }}
            >
              <Icon name={p.icon} size={15} />
              {p.label}
            </button>
          );
        })}
        {page === 'twin' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 6, fontSize: 13.5, minWidth: 0, overflow: 'hidden' }}>
            {view === 'nation' && <MapCrumbs />}
            {store && (
              <>
                <Icon name="right" size={13} color={STYLE.textFaint} />
                <button className="btn ghost sm" style={{ padding: '0 6px' }} onClick={() => { a.goNation(); const m = METROS.find((x) => x.name === store.market); if (m) goMetro(m); }}>
                  {store.market}
                </button>
                <Icon name="right" size={13} color={STYLE.textFaint} />
                <span style={{ fontWeight: 600, padding: '0 6px', whiteSpace: 'nowrap' }}>{store.name.replace(`${store.market} — `, '').replace(`${store.city} — `, '')}</span>
              </>
            )}
          </span>
        )}
      </nav>
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center', flexShrink: 0 }}>
        <button className="btn primary" aria-pressed={hud} style={{ height: 38, padding: '0 16px', fontSize: 15, fontWeight: 700 }} onClick={a.togglePresenterHud} title="Guided tour of the eleven priorities (P, then ← →)">
          <Icon name="play" size={15} />
          Tour
        </button>
        <Downloads />
        <button className="btn ghost" style={{ height: 34, position: 'relative', color: activityOpen ? STYLE.text : STYLE.textMuted, background: activityOpen ? STYLE.plane : 'transparent' }} onClick={() => a.toggleActivity()} title="Messages, tasks and visits for this seat (N)" aria-label={`Activity, ${inbox} for you`}>
          <Icon name="bell" size={16} />
          Activity
          {inbox > 0 && (
            <span className="tnum" style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: ACCENT, color: '#fff', fontSize: 11.5, fontWeight: 600, display: 'inline-grid', placeItems: 'center' }}>
              {inbox}
            </span>
          )}
        </button>
        <RoleSwitcher />
      </div>
    </header>
  );
}

/* ---------- filters, overlays and signals ---------- */

export function FilterChips({ compact = false }: { compact?: boolean }) {
  const filters = useApp((s) => s.filters);
  const a = useApp();
  const n = filterCount(filters);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {AREAS.map((x) => (
        <button key={x} className={`chip ${filters.area.includes(x) ? 'on' : ''}`} aria-pressed={filters.area.includes(x)} onClick={() => a.toggleArea(x)}>
          {x}
        </button>
      ))}
      <span style={{ width: 1, height: 18, background: STYLE.rule, margin: '0 2px' }} />
      {LAYOUTS.map((x) => (
        <button key={x} className={`chip ${filters.layout.includes(x) ? 'on' : ''}`} aria-pressed={filters.layout.includes(x)} onClick={() => a.toggleLayout(x)} title={x === 'N/S' ? 'Aisles run front to back' : 'A central drive aisle with gondolas either side'}>
          {x === 'N/S' ? 'N/S aisles' : 'Drive aisle'}
        </button>
      ))}
      <span style={{ width: 1, height: 18, background: STYLE.rule, margin: '0 2px' }} />
      {FEATURES.map((f) => {
        const v = filters.features[f.key];
        return (
          <button key={f.key} className={`chip ${v !== undefined ? 'on' : ''}`} aria-pressed={v !== undefined} onClick={() => a.cycleFeature(f.key)} title={`${f.label}. Click again for stores without, a third time to clear.`} style={v === false ? { background: STYLE.surface, color: STYLE.text, borderColor: STYLE.text, textDecoration: 'line-through' } : undefined}>
            {v === false ? `No ${f.short.toLowerCase()}` : f.short}
          </button>
        );
      })}
      {n > 0 && !compact && (
        <button className="btn ghost sm" onClick={a.clearFilters}>
          Clear
        </button>
      )}
    </div>
  );
}

function OverlayChips() {
  const overlays = useApp((s) => s.overlays);
  const scenarios = useApp((s) => s.scenarios);
  const a = useApp();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  useSignalsKey(setOpen);
  const family: Record<string, OverlayKey> = { weather: 'weather', health: 'flu', event: 'events' };
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', position: 'relative' }} ref={ref}>
      {OVERLAYS.map((o) => (
        <button key={o.key} className={`chip signal ${overlays[o.key] ? 'on' : ''}`} aria-pressed={overlays[o.key]} onClick={() => a.toggleOverlay(o.key)} title={`Source: ${o.source}`}>
          {o.label}
        </button>
      ))}
      <button className="btn sm" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Switch a signal on and watch the estate respond (S)">
        <Icon name="layers" size={14} />
        Signals{scenarios.length ? ` · ${scenarios.length}` : ''}
      </button>
      {open && (
        <div className="float rise" style={{ position: 'absolute', left: 0, top: 36, width: 440, padding: 8, zIndex: 50 }}>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted, padding: '4px 8px 8px' }}>What is happening around the stores. Switch one on and the map, the twins and every chart re-forecast.</div>
          {SCENARIOS.map((s) => {
            const on = scenarios.includes(s.id);
            return (
              <button
                key={s.id}
                onClick={() => {
                  a.toggleScenario(s.id);
                  if (!on && !overlays[family[s.kind]]) a.toggleOverlay(family[s.kind]);
                }}
                aria-pressed={on}
                style={{ display: 'grid', gridTemplateColumns: '20px 1fr', gap: 8, width: '100%', textAlign: 'left', padding: '8px', border: 'none', borderRadius: 8, background: on ? STYLE.accentWash : 'transparent' }}
              >
                <span style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${on ? ACCENT : STYLE.ruleStrong}`, background: on ? ACCENT : 'transparent', display: 'grid', placeItems: 'center', marginTop: 2 }}>{on && <Icon name="check" size={12} color="#fff" />}</span>
                <span>
                  <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600 }}>{s.label}</span>
                  <span style={{ display: 'block', fontSize: 12.5, color: STYLE.textMuted }}>{s.brief}</span>
                  <span style={{ display: 'block', fontSize: 11.5, color: STYLE.textFaint, marginTop: 2 }}>Source: {s.source}</span>
                </span>
              </button>
            );
          })}
          {scenarios.length > 0 && (
            <div style={{ padding: '6px 8px 2px' }}>
              <button className="btn ghost sm" onClick={a.clearScenarios}>
                Clear signals
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The strip under the top bar: estate filters and overlays on the map, zone jumps and view controls in a store. */
export function ContextBar() {
  const view = useApp((s) => s.view);
  const page = useApp((s) => s.page);
  const storeId = useApp((s) => s.storeId);
  const zoneId = useApp((s) => s.zoneId);
  const labelsOn = useApp((s) => s.labelsOn);
  const cameraMode = useApp((s) => s.cameraMode);
  const a = useApp();
  const { view: stores, filtered, scope } = useScope();
  if (page !== 'twin') return null;
  const store = storeId ? storeById(storeId) : null;
  if (view !== 'nation' && store) {
    return (
      <div style={{ position: 'fixed', top: 68, left: 16, zIndex: 35, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start', maxWidth: 'calc(100vw - 500px)' }}>
        <div className="card" style={{ padding: '8px 12px', boxShadow: STYLE.shadowSm }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {store.name} <span className="tnum" style={{ fontWeight: 400, color: STYLE.textMuted }}>#{store.number}</span>
          </div>
          <div style={{ fontSize: 12.5, color: STYLE.textMuted }}>{describeStore(store)} · {store.district}</div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {zonesFor(store).map((z) => (
            <button key={z.id} className={`chip ${zoneId === z.id ? 'on' : ''}`} onClick={() => a.focusZone(zoneId === z.id ? null : z.id)} title={`${z.name} (${z.hotkey})`} style={{ background: zoneId === z.id ? undefined : 'rgba(255,255,255,0.92)' }}>
              <span className="tnum" style={{ opacity: 0.6 }}>{z.hotkey}</span>
              {z.short}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm" aria-pressed={labelsOn} onClick={a.toggleLabels} title="Numbers in place on the beacons (L)" style={{ borderColor: labelsOn ? STYLE.text : undefined }}>
            Labels
          </button>
          <button className="btn sm" aria-pressed={cameraMode === 'orbit'} onClick={a.toggleOrbit} title="Free orbit (O)" style={{ borderColor: cameraMode === 'orbit' ? STYLE.text : undefined }}>
            Orbit
          </button>
          <button className="btn sm" onClick={a.resetView} title="Back to the storefront (R)">
            Reset view
          </button>
          <OverlayChipsCompact />
        </div>
      </div>
    );
  }
  return (
    <div style={{ position: 'fixed', top: 68, left: 16, zIndex: 35, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start', maxWidth: 'calc(100vw - 500px)' }}>
      <div className="card" style={{ padding: '10px 12px', boxShadow: STYLE.shadowSm }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Icon name="filter" size={14} />
            Stores
          </span>
          <span className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted }}>
            {fmtInt(stores.length)} {filtered ? `of ${fmtInt(scope.kind === 'estate' ? ESTATE_TOTAL : stores.length)} ` : ''}in {scope.label.toLowerCase() === 'all stores' ? 'the estate' : scope.label}
          </span>
          {filtered && (
            <button className="linkish" style={{ fontSize: 12.5, marginLeft: 'auto' }} onClick={a.clearFilters}>
              Clear filters
            </button>
          )}
        </div>
        <FilterChips compact />
      </div>
      <OverlayChips />
    </div>
  );
}

/** In a store the signals still matter; the overlay layers do not. */
function OverlayChipsCompact() {
  const scenarios = useApp((s) => s.scenarios);
  const toggle = useApp((s) => s.toggleScenario);
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  useSignalsKey(setOpen);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn sm" onClick={() => setOpen((o) => !o)} title="Signals around this store (S)" style={{ borderColor: scenarios.length ? ACCENT : undefined }}>
        <Icon name="layers" size={14} />
        Signals{scenarios.length ? ` · ${scenarios.length}` : ''}
      </button>
      {open && (
        <div className="float rise" style={{ position: 'absolute', left: 0, top: 32, width: 300, padding: 6, zIndex: 50 }}>
          {SCENARIOS.map((s) => {
            const on = scenarios.includes(s.id);
            return (
              <button key={s.id} onClick={() => toggle(s.id)} aria-pressed={on} style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', textAlign: 'left', padding: '7px 8px', border: 'none', borderRadius: 7, background: on ? STYLE.accentWash : 'transparent', fontSize: 13.5 }}>
                <span style={{ width: 14, height: 14, borderRadius: 4, border: `1.5px solid ${on ? ACCENT : STYLE.ruleStrong}`, background: on ? ACCENT : 'transparent' }} />
                {s.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Zoom buttons on the map, so it works the same with a mouse, a trackpad or neither. */
export function MapControls() {
  const page = useApp((s) => s.page);
  const view = useApp((s) => s.view);
  if (page !== 'twin' || view !== 'nation') return null;
  const b: React.CSSProperties = { width: 36, height: 36, padding: 0, justifyContent: 'center', border: 'none', borderRadius: 0, background: 'transparent' };
  return (
    <div style={{ position: 'fixed', left: 16, bottom: 16, zIndex: 30, display: 'flex', gap: 8, alignItems: 'center' }}>
      <div className="card" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: STYLE.shadowSm }}>
        <button className="btn" style={b} onClick={() => zoomStep(1.8)} aria-label="Zoom in" title="Zoom in">
          <Icon name="plus" size={16} />
        </button>
        <span style={{ height: 1, background: STYLE.rule }} />
        <button className="btn" style={b} onClick={() => zoomStep(1 / 1.8)} aria-label="Zoom out" title="Zoom out">
          <Icon name="minus" size={16} />
        </button>
      </div>
      <button
        className="btn"
        style={{ height: 36, boxShadow: STYLE.shadowSm }}
        onClick={() => {
          useApp.getState().setMapFocus(null);
          goNational();
        }}
        title="Fit every store in the window"
      >
        <Icon name="fit" size={14} />
        Whole country
      </button>
      <span style={{ fontSize: 12, color: STYLE.textMuted, background: 'rgba(252,252,252,0.85)', padding: '2px 8px', borderRadius: 6 }}>Drag to move · scroll or pinch to zoom · click a store to open it</span>
    </div>
  );
}

/** Time scrubber across the store day. Overrides the live clock while in use. */
export function Scrubber() {
  const hour = useApp((s) => s.hour);
  const live = useApp((s) => s.live);
  const setHour = useApp((s) => s.setHour);
  const setLive = useApp((s) => s.setLive);
  const page = useApp((s) => s.page);
  const view = useApp((s) => s.view);
  // The day scrubber belongs to a store. The map always shows now.
  if (page !== 'twin' || view === 'nation') return null;
  const ticks = Array.from({ length: CLOSE_HOUR - OPEN_HOUR + 1 }, (_, i) => OPEN_HOUR + i);
  const pos = (h: number) => `${((h - OPEN_HOUR) / (CLOSE_HOUR - OPEN_HOUR)) * 100}%`;
  return (
    <div className="card tnum" style={{ position: 'fixed', left: 16, right: 16, bottom: 14, height: 52, zIndex: 30, display: 'flex', alignItems: 'center', gap: 14, padding: '0 14px', boxShadow: STYLE.shadowSm }}>
      <button className="btn sm" style={{ minWidth: 66, borderColor: live ? ACCENT : undefined }} onClick={() => setLive(!live)} aria-pressed={live}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: live ? ACCENT : STYLE.textFaint }} />
        {live ? 'Live' : 'Paused'}
      </button>
      <div style={{ position: 'relative', flex: 1, height: 30 }}>
        <input
          type="range"
          aria-label="Time of day"
          min={OPEN_HOUR}
          max={CLOSE_HOUR}
          step={1 / 12}
          value={hour}
          onChange={(e) => {
            setLive(false);
            setHour(Number(e.target.value));
          }}
          style={{ position: 'absolute', inset: 0, width: '100%', margin: 0, appearance: 'none', background: 'transparent', cursor: 'pointer' }}
        />
        <div style={{ position: 'absolute', left: 0, right: 0, top: 11, height: 2, borderRadius: 1, background: STYLE.rule, pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', left: 0, width: pos(hour), top: 11, height: 2, borderRadius: 1, background: STYLE.text, pointerEvents: 'none' }} />
        {ticks.map((h) => (
          <div key={h} style={{ position: 'absolute', left: pos(h), top: 16, pointerEvents: 'none' }}>{h % 3 === 1 && <span style={{ position: 'absolute', top: 2, left: -16, width: 32, textAlign: 'center', fontSize: 11, color: STYLE.textFaint }}>{fmtHour(h).replace(':00', '')}</span>}</div>
        ))}
        <div style={{ position: 'absolute', left: `calc(${pos(hour)} - 6px)`, top: 6, width: 12, height: 12, borderRadius: '50%', background: ACCENT, boxShadow: `0 0 0 3px ${STYLE.surface}`, pointerEvents: 'none' }} />
      </div>
      <span style={{ fontSize: 13.5, minWidth: 64, textAlign: 'right' }}>{fmtHour(hour)}</span>
      <style>{`input[type=range]::-webkit-slider-thumb{appearance:none;width:20px;height:30px;background:transparent;} input[type=range]::-moz-range-thumb{width:20px;height:30px;background:transparent;border:none;}`}</style>
    </div>
  );
}

/** Short label at each dolly stop. */
export function StopLabel({ label }: { label: string }) {
  const zoneId = useApp((s) => s.zoneId);
  if (zoneId) return null;
  return (
    <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 80, zIndex: 20, pointerEvents: 'none', textAlign: 'center' }}>
      <div style={{ fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em' }}>{label}</div>
      <div style={{ fontSize: 12, color: STYLE.textMuted, marginTop: 2 }}>Scroll to walk the store · drag to look around · click a beacon to open it · double-click anywhere to lean in</div>
    </div>
  );
}

/** Guided tour card. P toggles; ← → step. */
export function PresenterHud() {
  const on = useApp((s) => s.presenterHud);
  const step = useApp((s) => s.tourStep);
  const toggle = useApp((s) => s.togglePresenterHud);
  const page = useApp((s) => s.page);
  useEffect(() => {
    if (on) runTourStep(useApp.getState().tourStep);
  }, [on]);
  if (!on) return null;
  const t = TOUR[step];
  return (
    <div className="float rise" style={{ position: 'fixed', left: 16, bottom: page === 'twin' ? 80 : 16, width: 400, padding: '12px 14px', zIndex: 70 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted }}>
          Tour · {step + 1} of {TOUR.length}
        </span>
        <button className="btn ghost sm" onClick={toggle} aria-label="Close tour">
          <Icon name="close" size={14} />
        </button>
      </div>
      <div style={{ fontSize: 16, fontWeight: 600, marginTop: 2, letterSpacing: '-0.01em' }}>{t.title}</div>
      <div style={{ fontSize: 13.5, marginTop: 6, lineHeight: 1.45 }}>{t.talkingPoint}</div>
      <div style={{ fontSize: 12.5, marginTop: 8, color: STYLE.textMuted }}>Try: {t.nextClick}</div>
      <div style={{ display: 'flex', gap: 6, marginTop: 10, alignItems: 'center' }}>
        <button className="btn sm" disabled={step === 0} onClick={() => runTourStep(step - 1)}>
          Back
        </button>
        <button className="btn sm primary" disabled={step === TOUR.length - 1} onClick={() => runTourStep(step + 1)}>
          Next
        </button>
        <span style={{ display: 'inline-flex', gap: 3, marginLeft: 'auto' }}>
          {TOUR.map((x, i) => (
            <button key={x.id} onClick={() => runTourStep(i)} aria-label={`Step ${i + 1}: ${x.title}`} title={x.title} style={{ width: 14, height: 14, padding: 0, border: 'none', background: 'none', display: 'grid', placeItems: 'center' }}>
              <span style={{ width: i === step ? 8 : 6, height: i === step ? 8 : 6, borderRadius: '50%', background: i === step ? ACCENT : STYLE.ruleStrong }} />
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}

export function Toast() {
  const toast = useApp((s) => s.toast);
  const page = useApp((s) => s.page);
  if (!toast) return null;
  return (
    <div style={{ position: 'fixed', left: 0, right: 0, bottom: page === 'twin' ? 84 : 28, zIndex: 120, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
      <div key={toast.id} role="status" className="rise" style={{ background: STYLE.text, color: '#fff', padding: '9px 14px', borderRadius: 10, fontSize: 13.5, boxShadow: STYLE.shadow, display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
        <Icon name="check" size={15} color="#fff" />
        {toast.text}
      </div>
    </div>
  );
}
