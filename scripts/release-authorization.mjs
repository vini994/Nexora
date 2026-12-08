import { emailFor, fixtureId, probeFor, releasePassword, roles } from './release-fixtures.mjs';

export async function verifyAuthorization(origin) {
  const password = releasePassword();
  let allowed = 0;
  let denied = 0;
  let emptySearches = 0;
  const resources = (tenant, project) => [
    '/v1/projects/' + fixtureId('project', tenant, project),
    '/v1/dashboards/projects/' + fixtureId('project', tenant, project),
    '/v1/tasks/' + fixtureId('task', tenant, project, 6),
    '/v1/documents/' + fixtureId('document', tenant, project, 0),
    '/v1/meetings/' + fixtureId('meeting', tenant, project, 0),
    '/v1/comments?entityType=TASK&entityId=' + fixtureId('task', tenant, project, 6),
    '/v1/agents/runs/' + fixtureId('run', tenant, project, 1),
    '/v1/agents/approvals/' + fixtureId('approval', tenant, project, 1),
  ];
  const send = (path, options) =>
    fetch(origin + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      ...options,
    });
  for (const role of roles) {
    const login = await send('/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailFor(0, role), password }),
    });
    const session = await login.json();
    if (login.status !== 200 || session.activeTenant?.id !== fixtureId('tenant', 0))
      throw new Error(`Failed fixture login for ${role}`);
    const auth = { headers: { Authorization: `Bearer ${session.accessToken}` } };
    const rejectResources = async (paths) => {
      for (const path of paths) {
        const response = await send(path, auth);
        await response.arrayBuffer();
        if (![403, 404].includes(response.status))
          throw new Error(
            `Unexpected denied-resource status ${response.status} for ${role} at ${path.split('/')[2]}`,
          );
        denied++;
      }
    };
    const rejectSearch = async (tenant, project) => {
      const response = await send(
        '/v1/search?' +
          new URLSearchParams({
            mode: 'hybrid',
            query: probeFor(tenant, project),
            projectId: fixtureId('project', tenant, project),
          }),
        auth,
      );
      const body = await response.json();
      if (response.status !== 200 || !Array.isArray(body.items) || body.items.length !== 0)
        throw new Error(`Search exceeded ${role} visibility`);
      emptySearches++;
    };
    await rejectResources(resources(1, 0));
    await rejectSearch(1, 0);
    if (!['OWNER', 'ADMIN'].includes(role)) {
      await rejectResources(resources(0, 1));
      await rejectSearch(0, 1);
    }
    const allowedResources = resources(0, 0).slice(0, 6);
    for (const path of allowedResources) {
      const response = await send(path, auth);
      await response.arrayBuffer();
      if (response.status !== 200)
        throw new Error(
          `Expected visible-resource status for ${role} at ${path.split('/')[2]}, got ${response.status}`,
        );
      allowed++;
    }
  }
  return { roles: roles.length, allowed, denied, emptySearches };
}
