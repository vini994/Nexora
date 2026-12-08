import { NexoraApiClient, WorkspaceContextChangedError } from '../../packages/api-client/src';

describe('Browser API client', () => {
  it('serializes queries, scopes credentials, and surfaces the error envelope', async () => {
    const send = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValue(
      Response.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid request',
            validation: [{ field: 'cursor', constraints: ['cursor invalid'] }],
          },
          meta: {
            requestId: 'req-fixture',
            timestamp: '2026-12-07T00:00:00.000Z',
            path: '/v1/dashboards/projects',
            statusCode: 400,
          },
        },
        { status: 400, headers: { 'X-Request-Id': 'req-fixture' } },
      ),
    );
    const client = new NexoraApiClient({
      origin: 'https://api.example.test',
      fetch: send,
      accessToken: 'local-fixture',
    });
    await expect(
      client.request('DashboardController_projects', { query: { limit: 3, q: 'bug & release' } }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      requestId: 'req-fixture',
      validation: [{ field: 'cursor', constraints: ['cursor invalid'] }],
    });
    const [url, options] = send.mock.calls[0]!;
    expect(url).toEqual(
      new URL('https://api.example.test/v1/dashboards/projects?limit=3&q=bug+%26+release'),
    );
    expect(options?.credentials).toBe('omit');
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer local-fixture');
  });

  it('deduplicates refresh and discards results from an old workspace after a switch', async () => {
    let release!: (value: Response) => void;
    const waiting = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const send = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(Response.json({ accessToken: 'rotated', tenantId: 'workspace-a' }))
      .mockReturnValueOnce(waiting)
      .mockResolvedValueOnce(
        Response.json({
          accessToken: 'switched',
          activeTenant: { id: 'workspace-b', role: 'MEMBER', name: 'B', slug: 'b' },
        }),
      );
    const client = new NexoraApiClient({
      origin: 'https://api.example.test',
      fetch: send,
      accessToken: 'start',
      tenantId: 'workspace-a',
    });
    await expect(Promise.all([client.refresh(), client.refresh()])).resolves.toEqual([
      'rotated',
      'rotated',
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[1]?.credentials).toBe('include');
    expect(new Headers(send.mock.calls[0]?.[1]?.headers).has('Authorization')).toBe(false);
    const oldRead = client.request('DashboardController_tenant');
    await client.switchTenant('workspace-b');
    release(Response.json({ projects: [] }));
    await expect(oldRead).rejects.toBeInstanceOf(WorkspaceContextChangedError);
    expect(client.tenantId).toBe('workspace-b');
    expect(client.accessToken).toBe('switched');
  });
});
