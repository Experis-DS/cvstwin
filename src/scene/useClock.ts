import { useEffect } from 'react';
import { useApp } from '../state/store';

/** Simulated live clock: metrics tick every ~4 s. The scrubber pauses it. */
export function useClock() {
  useEffect(() => {
    const id = setInterval(() => useApp.getState().tickClock(), 4000);
    return () => clearInterval(id);
  }, []);
}
