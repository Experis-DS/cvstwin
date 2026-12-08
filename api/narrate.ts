import { handleNarrate, CORS, type NarrateRequest } from './_narrate';

export const config = { runtime: 'edge' };

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });
  const body = (await req.json().catch(() => null)) as NarrateRequest | null;
  if (!body) return new Response('bad request', { status: 400 });
  return handleNarrate(body, process.env.ANTHROPIC_API_KEY);
}
