import { create } from 'zustand';
import catalog from '../config/catalog.json';

/**
 * Frames from the store's vision system. In the demo they are rendered
 * from the twin's own geometry (see VisionCapture) — a stand-in with the
 * exact shape of the real thing: one frame per case, bay, queue or floor
 * spot, indexed hourly, plus a live frame on request, each carrying the
 * detector's boxes.
 *
 * Wire a real feed by setting `vision.feed` in catalog.json to a URL
 * template ({store} {camera} {preset} {hour} {stamp}); the panel then
 * loads that image instead and keeps the detections.
 */

export interface Detection {
  id: string;
  label: string;
  detail?: string;
  /** act = needs a colleague; note = the detector reporting what it counts. */
  tone: 'act' | 'note';
  /** Box in frame fractions (0..1). */
  x: number;
  y: number;
  w: number;
  h: number;
  confidence: number;
}

export type FrameKind = 'live' | 'index';

export interface Frame {
  key: string;
  kind: FrameKind;
  url: string;
  camera: string;
  preset: string;
  zoneShort: string;
  /** Sim hour the frame is stamped with. */
  hour: number;
  /** Wall-clock style stamp, e.g. "MON 21 SEP · 16:31:07". */
  stamp: string;
  live: boolean;
  detections: Detection[];
  renderedAt: number;
}

export interface FrameRequest {
  key: string;
  storeId: string;
  zoneId: string;
  index: number;
  hour: number;
  live: boolean;
}

export const frameKey = (storeId: string, zoneId: string, index: number, hour: number, live: boolean) => `${storeId}|${zoneId}|${index}|${live ? 'live' : `h${hour}`}`;

interface VisionState {
  frames: Record<string, Frame>;
  queue: FrameRequest[];
  request: (r: FrameRequest) => void;
  put: (f: Frame) => void;
}

export const useVision = create<VisionState>((set, get) => ({
  frames: {},
  queue: [],
  request: (r) => {
    const s = get();
    if (!r.live && s.frames[r.key]) return;
    if (s.queue.some((q) => q.key === r.key)) return;
    set({ queue: [...s.queue, r] });
  },
  put: (f) => set((s) => ({ frames: { ...s.frames, [f.key]: f } })),
}));

/** Pop the next request (called by the renderer each frame). */
export function nextRequest(): FrameRequest | undefined {
  const s = useVision.getState();
  if (!s.queue.length) return undefined;
  const [head, ...rest] = s.queue;
  useVision.setState({ queue: rest });
  return head;
}

export const VISION = (catalog as { vision?: { label: string; cadence: string; feed: string; sources: string[] } }).vision ?? { label: 'Store vision', cadence: 'hourly index, live on request', feed: '', sources: [] };

/** Real-feed URL for a frame when a feed template is configured. */
export function feedUrl(f: Frame, storeId: string): string | null {
  if (!VISION.feed) return null;
  return VISION.feed
    .replace('{store}', encodeURIComponent(storeId))
    .replace('{camera}', encodeURIComponent(f.camera.replace(' ', '-')))
    .replace('{preset}', encodeURIComponent(f.preset))
    .replace('{hour}', String(Math.floor(f.hour)))
    .replace('{stamp}', encodeURIComponent(f.stamp));
}
