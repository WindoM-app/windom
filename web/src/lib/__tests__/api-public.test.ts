import { afterEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn(async (_key: string, fallback: unknown) => fallback);
vi.mock('../chrome-storage', () => ({
  localStore: { get: (k: string, f: unknown) => get(k, f), set: vi.fn(async () => true) },
}));

const { ApiError, apiDelete, apiGetPublic, apiPost } = await import('../api');

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('public and typed requests', () => {
  it('apiGetPublic sends no token and no cookie, and never refreshes on 401', async () => {
    get.mockResolvedValue('would-be-a-token');
    const fetchMock = vi.fn(async (..._args: unknown[]) => json(401, { message: 'no' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiGetPublic('/templates')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toHaveLength(1);
  });

  it('an error carries the status and the server code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(403, { message: 'Verify', code: 'EMAIL_NOT_VERIFIED' })),
    );
    const err = (await apiPost('/templates', {}).catch((e: unknown) => e)) as InstanceType<typeof ApiError>;
    expect(err.status).toBe(403);
    expect(err.code).toBe('EMAIL_NOT_VERIFIED');
    expect(err.message).toBe('Verify');
  });

  it('apiDelete sends DELETE', async () => {
    get.mockResolvedValue(null);
    const fetchMock = vi.fn(async (..._args: unknown[]) => json(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);
    await apiDelete('/templates/abc');
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe('DELETE');
  });
});

describe('a success that is not JSON', () => {
  it('becomes a friendly ApiError, not a raw SyntaxError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>captive portal</html>', { status: 200 })),
    );
    const err = (await apiGetPublic('/templates').catch((e: unknown) => e)) as InstanceType<typeof ApiError>;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toMatch(/unexpected response/i);
    expect(err.message).not.toMatch(/JSON|token/);
  });
});
