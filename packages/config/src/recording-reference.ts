import { isIP } from 'node:net';

// Only operator-selected recording origins are eligible outside local tests.
export function isRecordingReferenceAllowed(
  value: string,
  origins: string | undefined,
  local: boolean,
) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash || url.search) return false;
    if (local && url.protocol === 's3:') return Boolean(url.hostname);
    if (url.protocol !== 'https:') return false;
    const hostname = url.hostname
      .replace(/^\[|\]$/g, '')
      .toLowerCase()
      .replace(/\.$/, '');
    if (
      isIP(hostname) ||
      !hostname.includes('.') ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local')
    )
      return false;
    if (local && !origins) return true;
    return (origins ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .includes(url.origin);
  } catch {
    return false;
  }
}
