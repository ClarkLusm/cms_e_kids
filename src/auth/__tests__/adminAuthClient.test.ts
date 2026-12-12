import { describe, expect, it, vi } from 'vitest';
import { CmsApiError } from '../../api/apiErrors';
import { createAdminAuthClient } from '../adminAuthClient';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createAdminAuthClient', () => {
  it('login gửi email đã trim + lowercase, credentials include và parse { accessToken, admin } với quyền lessons:write', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        accessToken: 'jwt-abc',
        admin: {
          id: 'adm-1',
          email: 'admin@ekids.vn',
          name: 'Quản trị viên',
          roles: ['admin'],
          permissions: ['lessons:write'],
        },
      }),
    );

    const client = createAdminAuthClient({
      baseUrl: 'http://localhost:3000/api/',
      fetchImpl: fetchMock,
    });

    const session = await client.login('  Admin@Ekids.VN ', 'Secret#123');

    expect(session).toEqual({
      accessToken: 'jwt-abc',
      admin: {
        id: 'adm-1',
        email: 'admin@ekids.vn',
        name: 'Quản trị viên',
        roles: ['admin'],
        permissions: ['lessons:write'],
      },
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/admin/auth/login');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'admin@ekids.vn',
      password: 'Secret#123',
    });
  });

  it('refresh hỗ trợ AbortSignal, luôn gửi credentials include và parse linh hoạt { access_token, user }', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: 'snake-token-1',
          user: {
            id: 42,
            email: 'editor@ekids.vn',
            role: 'editor',
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: 'fresh-token-2',
          admin: {
            id: '42',
            email: 'editor@ekids.vn',
            roles: ['editor'],
            permissions: ['classes:read'],
          },
        }),
      );

    const client = createAdminAuthClient({
      baseUrl: 'http://localhost:3000/api',
      fetchImpl: fetchMock,
    });

    const loggedIn = await client.login('editor@ekids.vn', 'pw');
    expect(loggedIn).toEqual({
      accessToken: 'snake-token-1',
      admin: {
        id: '42',
        email: 'editor@ekids.vn',
        name: undefined,
        roles: ['editor'],
        permissions: [],
      },
    });

    const controller = new AbortController();
    const refreshed = await client.refresh(controller.signal);
    expect(refreshed.accessToken).toBe('fresh-token-2');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:3000/api/admin/auth/refresh',
    );
    expect(fetchMock.mock.calls[1][1]?.credentials).toBe('include');
    expect(fetchMock.mock.calls[1][1]?.signal).toBe(controller.signal);
  });

  it('logout gửi POST /admin/auth/logout với credentials include và Bearer token khi có', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = createAdminAuthClient({
      baseUrl: 'http://localhost:3000/api',
      fetchImpl: fetchMock,
    });

    await client.logout('tok-logout');
    await client.logout(null);

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/admin/auth/logout',
    );
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include');
    expect(
      (fetchMock.mock.calls[0][1]?.headers as Record<string, string> | undefined)
        ?.Authorization,
    ).toBe('Bearer tok-logout');

    expect(fetchMock.mock.calls[1][1]?.credentials).toBe('include');
    expect(
      (fetchMock.mock.calls[1][1]?.headers as Record<string, string> | undefined)
        ?.Authorization,
    ).toBeUndefined();
  });

  it('ném CmsApiError tiếng Việt khi API trả về 200 HTML, 401, 423 hoặc lỗi mạng', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html><body>Not JSON</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ statusCode: 401, message: 'Unauthorized' }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse({ statusCode: 423, message: 'Locked' }, 423),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const client = createAdminAuthClient({
      baseUrl: 'http://localhost:3000/api',
      fetchImpl: fetchMock,
    });

    await expect(client.refresh()).rejects.toMatchObject({
      name: 'CmsApiError',
      status: 200,
      kind: 'server',
      title: 'Phản hồi từ máy chủ không đúng định dạng dữ liệu',
    });

    await expect(client.login('a@b.vn', 'x')).rejects.toSatisfy(
      (err: unknown) => err instanceof CmsApiError && err.status === 401,
    );
    await expect(client.login('a@b.vn', 'x')).rejects.toSatisfy(
      (err: unknown) => err instanceof CmsApiError && err.status === 423,
    );
    await expect(client.refresh()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof CmsApiError &&
        err.status === 0 &&
        err.kind === 'network',
    );
  });
});
