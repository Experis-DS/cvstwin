import { useState, type FormEvent, type ReactNode } from 'react';
import catalog from '../config/catalog.json';
import { STYLE } from '../style/tokens';
import { sha256 } from '../data/sha256';

/**
 * The access screen. `access.sha256` in config/catalog.json is the SHA-256 of
 * the lower-cased code; leave it empty and the tool opens straight away.
 *
 * This keeps casual visitors out. It is not security: the check runs in the
 * browser, on a public static site, so the app's files are still fetchable.
 */
const KEY = 'sit-access';
const want = catalog.access.sha256.trim().toLowerCase();

function remembered() {
  try {
    return localStorage.getItem(KEY) === want;
  } catch {
    return false;
  }
}

export function Gate({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(() => !want || remembered());
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  if (open) return <>{children}</>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (sha256(code.trim().toLowerCase()) !== want) {
      setWrong(true);
      return;
    }
    try {
      localStorage.setItem(KEY, want);
    } catch {
      /* private mode: open for this visit only */
    }
    setOpen(true);
  };

  return (
    <main style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: STYLE.bg, padding: 24 }}>
      <form onSubmit={submit} className="card" style={{ width: 'min(400px, 100%)', padding: '28px 28px 26px', boxShadow: STYLE.shadow }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>{catalog.program}</h1>
          <span style={{ fontSize: 11.5, color: STYLE.textMuted, border: `1px solid ${STYLE.rule}`, borderRadius: 999, padding: '1px 8px', whiteSpace: 'nowrap' }}>Demo · synthetic data</span>
        </div>
        <p style={{ fontSize: 14.5, color: STYLE.textMuted, margin: '8px 0 18px' }}>Enter the access code to open the demo.</p>
        <label htmlFor="access-code" style={{ display: 'block', fontSize: 12.5, color: STYLE.textMuted, marginBottom: 6 }}>
          Access code
        </label>
        <input
          id="access-code"
          type="password"
          value={code}
          autoFocus
          autoComplete="off"
          aria-invalid={wrong}
          aria-describedby={wrong ? 'access-error' : undefined}
          onChange={(e) => {
            setCode(e.target.value);
            setWrong(false);
          }}
          style={{ width: '100%', height: 44, padding: '0 12px', fontSize: 16, borderRadius: 9, border: `1px solid ${wrong ? STYLE.text : STYLE.ruleStrong}`, background: STYLE.surface, outlineColor: 'var(--color-accent)' }}
        />
        <div id="access-error" role="alert" style={{ minHeight: 20, fontSize: 13, marginTop: 6 }}>
          {wrong ? 'That code does not match. Check it and try again.' : ''}
        </div>
        <button type="submit" className="btn primary" disabled={!code.trim()} style={{ width: '100%', height: 42, justifyContent: 'center', fontSize: 15, fontWeight: 700, marginTop: 6 }}>
          Open the demo
        </button>
      </form>
    </main>
  );
}
