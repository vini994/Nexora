import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';

export default async function setup() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  process.env.VITE_NEXORA_API_ORIGIN = 'http://127.0.0.1:3000';
  process.env.VITE_NEXORA_REALTIME_ORIGIN = '';
  const servers: ViteDevServer[] = [];
  const close = async () => {
    await Promise.all(servers.map((server) => server.close()));
  };

  try {
    for (const [mode, port] of [
      ['demo', 5181],
      ['development', 5182],
    ] as const) {
      const server = await createServer({
        root,
        mode,
        cacheDir: fileURLToPath(new URL(`../node_modules/.vite-test-${mode}`, import.meta.url)),
        server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
      });
      servers.push(server);
      await server.listen();
    }
    return close;
  } catch (error) {
    await close();
    throw error;
  }
}
