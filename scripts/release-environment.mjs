export function releaseDatabase(value) {
  const url = new URL(value ?? '');
  const allowedParams = new Set([
    'schema',
    'connection_limit',
    'pool_timeout',
    'connect_timeout',
    'sslmode',
  ]);
  if (
    [...url.searchParams.keys()].some((key) => !allowedParams.has(key)) ||
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !/^\/nexora_release_[a-z0-9_]+$/.test(url.pathname) ||
    (url.searchParams.get('schema') ?? 'public') !== 'public'
  ) {
    throw new Error(
      'Use a local disposable nexora_release_* PostgreSQL database in the public schema',
    );
  }
  return url.toString();
}

export function localApi(value) {
  const url = new URL(value ?? 'http://127.0.0.1:3210');
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Use a loopback API origin');
  }
  return url.origin;
}

export function releasePassword() {
  const password = process.env.RELEASE_PASSWORD;
  if (!password || password.length < 16)
    throw new Error('Set RELEASE_PASSWORD to a disposable password of at least 16 characters');
  return password;
}
