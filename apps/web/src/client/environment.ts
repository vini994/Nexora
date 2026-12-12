export const isMock = __NEXORA_DEMO__;

export function readOrigin(raw?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const url = new URL(raw);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new TypeError('Configure a trusted HTTPS origin or a local HTTP origin without a path.');
  }
  return url.origin;
}
