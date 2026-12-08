import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Version from package.json; short commit from git when building inside the repo. */
function buildInfo() {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let sha = 'local';
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'local';
  } catch {
    /* not a git checkout (CI tarball, sandbox) */
  }
  return { version: pkg.version, sha, date: new Date().toISOString().slice(0, 10) };
}

/** Serves /api/narrate in `npm run dev` with the same handler Vercel runs. */
function devApi(env: Record<string, string>): Plugin {
  return {
    name: 'dev-api-narrate',
    configureServer(server) {
      server.middlewares.use('/api/narrate', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const mod = await server.ssrLoadModule('/api/_narrate.ts');
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
        const out: Response = await mod.handleNarrate(body, env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY);
        res.statusCode = out.status;
        out.headers.forEach((v, k) => res.setHeader(k, v));
        if (!out.body) {
          res.end();
          return;
        }
        const reader = out.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
        res.end();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const info = buildInfo();
  return {
    define: { __APP_VERSION__: JSON.stringify(info.version), __BUILD_SHA__: JSON.stringify(info.sha), __BUILD_DATE__: JSON.stringify(info.date) },
    // Relative asset paths so the same build works at / (Vercel) and under a sub-path (GitHub Pages).
    base: './',
    plugins: [react(), devApi(env)],
    server: { port: 5173 },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1200,
      rolldownOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : id.includes('node_modules/recharts') || id.includes('node_modules/d3') ? 'charts' : undefined) } },
    },
  };
});
