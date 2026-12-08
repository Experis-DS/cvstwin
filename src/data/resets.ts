import type { StoreConfig } from '../config/types';
import { clamp, hashString, noise1 } from './rng';
import { personFor, type Person } from './people';
import type { StoreNode } from './rollup';

/**
 * Assortment resets and sign packages. A reset is a new set of record with
 * a due date; the twin compares every bay in scope to that set the day it
 * is due and every day after, so "done" means the cameras agree, not that
 * a box was ticked.
 */

export interface ResetProgram {
  id: string;
  name: string;
  kind: 'Category reset' | 'Seasonal set' | 'End-cap flip' | 'Sign package';
  /** Catalog category id, or 'seasonal' / 'endcaps'. */
  category: string;
  /** Which zone in the twin shows it. */
  zoneId: 'aisles' | 'seasonal' | 'endcaps';
  due: string;
  /** Negative once past due. */
  daysLeft: number;
  scopeNote: string;
  applies: (s: StoreConfig) => boolean;
  /** Where a typical store should be today, 0..100. */
  expected: number;
  /** Labor hours per store in the plan. */
  hours: number;
  owner: Person;
  note: string;
}

export const RESETS: ResetProgram[] = [
  { id: 'holiday', name: 'Holiday seasonal set', kind: 'Seasonal set', category: 'seasonal', zoneId: 'seasonal', due: 'Mon Dec 7', daysLeft: -1, scopeNote: 'All stores outside Target', applies: (s) => !s.features.inTarget, expected: 100, hours: 9, owner: personFor('categoryManager', null, { category: 'snacks' }), note: 'Due yesterday. Stores still on the fall set are selling the wrong season.' },
  { id: 'coldflu', name: 'Cough, cold & flu winter reset', kind: 'Category reset', category: 'coldflu', zoneId: 'aisles', due: 'Fri Dec 11', daysLeft: 3, scopeNote: 'All stores', applies: () => true, expected: 72, hours: 6, owner: personFor('categoryManager', null, { category: 'coldflu' }), note: 'New adjacencies for store-brand cold relief; 14 SKUs in, 9 out.' },
  { id: 'circular50', name: 'Weekly circular end caps, week 50', kind: 'End-cap flip', category: 'endcaps', zoneId: 'endcaps', due: 'Sun Dec 13', daysLeft: 5, scopeNote: 'All stores outside Target', applies: (s) => !s.features.inTarget, expected: 18, hours: 2, owner: personFor('merchLead'), note: 'Flips every Sunday before open. The twin checks header sign and product by 10am.' },
  { id: 'photogifts', name: 'Photo gifts sign package', kind: 'Sign package', category: 'endcaps', zoneId: 'endcaps', due: 'Thu Dec 10', daysLeft: 2, scopeNote: 'Stores with photo labs', applies: (s) => s.features.photoLab, expected: 64, hours: 1, owner: personFor('merchLead'), note: 'Counter mat, kiosk topper and two shelf strips. Order-by dates change on the 14th.' },
  { id: 'beauty', name: 'Beauty wall refresh', kind: 'Category reset', category: 'cosmetics', zoneId: 'aisles', due: 'Fri Dec 18', daysLeft: 10, scopeNote: 'Medium and large stores outside Target', applies: (s) => !s.features.inTarget && s.template.footprint !== 'S', expected: 34, hours: 14, owner: personFor('categoryManager', null, { category: 'cosmetics' }), note: 'Largest reset of the quarter: 3 bays, new fixtures in large stores.' },
  { id: 'vitamins', name: 'Vitamins new-year reset', kind: 'Category reset', category: 'vitamins', zoneId: 'aisles', due: 'Mon Jan 4', daysLeft: 27, scopeNote: 'All stores', applies: () => true, expected: 4, hours: 7, owner: personFor('categoryManager', null, { category: 'vitamins' }), note: 'Kits ship Dec 21. Nothing expected on shelf before then.' },
];

export const resetById = (id: string) => RESETS.find((r) => r.id === id);

export type ResetState = 'Verified' | 'Done, awaiting check' | 'In progress' | 'Not started';

export interface StoreReset {
  /** Share of bays matching the new set, 0..100, as the cameras see it. */
  done: number;
  state: ResetState;
  /** Behind where a typical store should be today. */
  behind: boolean;
  /** Days late, when past due and not complete. */
  late: number;
}

/** A store's progress on a program: the program's expected pace bent by the store's own reset KPI. */
export function storeReset(p: ResetProgram, node: StoreNode): StoreReset {
  const kpi = Number.isNaN(node.kpis.reset) ? 95 : node.kpis.reset;
  const lag = (95.5 - kpi) / 20; // 0 typical … 1+ badly behind
  const jitter = noise1(`${node.store.id}:rs:${p.id}`);
  let done = p.expected >= 100 ? 100 - Math.max(0, lag) * 55 - Math.max(0, jitter - 0.55) * 60 : p.expected * (1 - clamp(lag, -0.2, 1) * 0.8) + jitter * Math.min(22, p.expected * 0.5 + 4);
  done = clamp(Math.round(done), 0, 100);
  const verified = done >= 100 && ((hashString(`${node.store.id}:rv:${p.id}`) % 10) < 8 || p.daysLeft < 0);
  const state: ResetState = done >= 100 ? (verified ? 'Verified' : 'Done, awaiting check') : done > 3 ? 'In progress' : 'Not started';
  return { done, state, behind: done < p.expected - 15, late: p.daysLeft < 0 && done < 100 ? -p.daysLeft : 0 };
}

export interface ResetRollup {
  program: ResetProgram;
  inScope: number;
  /** Mean completion across stores in scope, 0..100. */
  completion: number;
  verified: number;
  awaiting: number;
  inProgress: number;
  notStarted: number;
  behind: number;
  /** Labor hours still to do across the scope. */
  hoursLeft: number;
  /** The stores furthest behind, worst first. */
  laggards: { node: StoreNode; reset: StoreReset }[];
}

export function resetRollup(p: ResetProgram, nodes: StoreNode[], laggards = 6): ResetRollup {
  const scope = nodes.filter((n) => p.applies(n.store));
  const rows = scope.map((node) => ({ node, reset: storeReset(p, node) }));
  const count = (s: ResetState) => rows.filter((r) => r.reset.state === s).length;
  const completion = rows.reduce((a, r) => a + r.reset.done, 0) / Math.max(1, rows.length);
  return {
    program: p,
    inScope: rows.length,
    completion,
    verified: count('Verified'),
    awaiting: count('Done, awaiting check'),
    inProgress: count('In progress'),
    notStarted: count('Not started'),
    behind: rows.filter((r) => r.reset.behind).length,
    hoursLeft: Math.round(rows.reduce((a, r) => a + ((100 - r.reset.done) / 100) * p.hours, 0)),
    laggards: rows
      .filter((r) => r.reset.behind || r.reset.late > 0)
      .sort((a, b) => a.reset.done - b.reset.done || Number(b.node.store.drillable) - Number(a.node.store.drillable))
      .slice(0, laggards),
  };
}
