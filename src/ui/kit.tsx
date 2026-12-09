import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { STYLE, ACCENT, VIZ } from '../style/tokens';
import type { Status } from '../data/rollup';
import { STATUS_LABEL } from '../data/rollup';
import type { Person } from '../data/people';

/** Shared small parts. Everything here is plain HTML styled from tokens. */

export const ICON = {
  external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
  chevronRight: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  chevron: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  bell: 'M6 9a6 6 0 0112 0c0 5 2 6 2 7H4c0-1 2-2 2-7zM10 20a2 2 0 004 0',
  filter: 'M4 6h16M7 12h10M10 18h4',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  map: 'M9 4l6 2 5-2v14l-5 2-6-2-5 2V6l5-2zM9 4v14M15 6v14',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  chat: 'M4 5h16v11H9l-5 4V5z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A16 16 0 014 5a1 1 0 011-1z',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  task: 'M5 4h14v16H5zM8 9l2 2 4-4M8 15h8',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  radio: 'M8 3h8v18H8zM11 7h2M12 17h.01',
  camera: 'M4 8h4l1.5-2h5L16 8h4v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c0-4 4-6 8-6s8 2 8 6',
  check: 'M5 12l4.5 4.5L19 7',
  spark: 'M3 17l5-6 4 3 4-7 5 5',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3',
  reset: 'M4 7h11a5 5 0 010 10H8M4 7l4-4M4 7l4 4',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  pin: 'M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  play: 'M7 5l12 7-12 7V5z',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v6M12 7.5h.01',
} as const;
export type IconName = keyof typeof ICON;

export function Icon({ name, size = 16, color = 'currentColor', style }: { name: IconName; size?: number; color?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', ...style }} aria-hidden>
      <path d={ICON[name]} />
    </svg>
  );
}

/** State, never colour alone: a shaped mark and a word. Red is reserved for "act now". */
export function StatusMark({ status, withLabel = false, size = 8 }: { status: Status; withLabel?: boolean; size?: number }) {
  const mark =
    status === 'act' ? (
      <span style={{ width: size, height: size, background: ACCENT, borderRadius: 2, display: 'inline-block', flex: 'none' }} />
    ) : status === 'watch' ? (
      <span style={{ width: size, height: size, border: `1.5px solid ${ACCENT}`, borderRadius: 2, display: 'inline-block', flex: 'none' }} />
    ) : (
      <span style={{ width: size, height: size, borderRadius: '50%', background: VIZ.contextSoft, display: 'inline-block', flex: 'none' }} />
    );
  if (!withLabel) return <span title={STATUS_LABEL[status]} style={{ display: 'inline-flex' }}>{mark}</span>;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: status === 'good' ? STYLE.textMuted : STYLE.text, fontWeight: status === 'act' ? 600 : 400, whiteSpace: 'nowrap' }}>
      {mark}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Avatar({ person, size = 28, ring = false }: { person: Pick<Person, 'initials' | 'name'>; size?: number; ring?: boolean }) {
  return (
    <span aria-hidden style={{ width: size, height: size, borderRadius: '50%', background: STYLE.plane, border: `1px solid ${ring ? STYLE.text : STYLE.ruleStrong}`, display: 'inline-grid', placeItems: 'center', fontSize: size * 0.4, fontWeight: 600, color: STYLE.text, flex: 'none', letterSpacing: '0.01em' }}>
      {person.initials}
    </span>
  );
}

export const PRESENCE_DOT: Record<Person['presence'], string> = { 'On the floor': VIZ.good, Available: VIZ.good, 'In a meeting': VIZ.warning, 'Off today': VIZ.context };

/** Close on outside click or Escape. */
export function useDismiss(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Escape closes the thing that is open and nothing else: the page's own Escape shortcut waits its turn.
      e.stopPropagation();
      onClose();
    };
    // Next tick, so the click that opened it doesn't close it.
    const id = setTimeout(() => document.addEventListener('mousedown', down), 0);
    document.addEventListener('keydown', key, true);
    return () => {
      clearTimeout(id);
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, onClose]);
  return ref;
}

export function Segmented<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div role="tablist" style={{ display: 'inline-flex', padding: 2, background: STYLE.plane, borderRadius: 9, border: `1px solid ${STYLE.rule}` }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button key={o.id} role="tab" aria-selected={on} onClick={() => onChange(o.id)} style={{ border: 'none', background: on ? STYLE.surface : 'transparent', boxShadow: on ? STYLE.shadowSm : 'none', borderRadius: 7, padding: size === 'sm' ? '3px 9px' : '5px 12px', fontSize: size === 'sm' ? 12.5 : 13.5, fontWeight: on ? 600 : 400, color: on ? STYLE.text : STYLE.textMuted, whiteSpace: 'nowrap' }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SectionHead({ title, note, right }: { title: string; note?: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 12 }}>
      <h2 style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</h2>
      {note && <span style={{ fontSize: 13, color: STYLE.textMuted }}>{note}</span>}
      {right && <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8, alignItems: 'center' }}>{right}</span>}
    </div>
  );
}

/** Measure a container's width so SVG charts can be drawn to fit. */
export function useWidth<T extends HTMLElement>(initial = 320) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth || initial);
    const ro = new ResizeObserver((es) => setW(Math.round(es[0].contentRect.width) || initial));
    ro.observe(el);
    return () => ro.disconnect();
  }, [initial]);
  return [ref, w] as const;
}

export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
export const fmtCompact = (n: number) => (Math.abs(n) >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}K` : fmtInt(n));
