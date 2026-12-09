import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { Gate } from './ui/Gate';
import { useApp } from './state/store';
import { ACCENT } from './style/tokens';

// The single signal colour can be swapped per call (?accent=hex); keep CSS in step with the scene.
document.documentElement.style.setProperty('--color-accent', ACCENT);
// dev/test hook
(window as unknown as { __app: typeof useApp }).__app = useApp;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gate>
      <App />
    </Gate>
  </StrictMode>,
);
