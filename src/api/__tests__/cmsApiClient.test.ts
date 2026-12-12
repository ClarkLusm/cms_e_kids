import { describe, expect, it, vi } from 'vitest';
import {
  AuthRequiredError,
  CmsApiError,
  ForbiddenEndpointError,
  SoftDeleteUnsupportedError,
  parseApiError,
} from '../apiErrors';
import {
  SOFT_DELETE_SUPPORTED_ENDPOINTS,
  assertAllowedEndpoint,
  createCmsApiClient,
  supportsSoftDeleteEndpoint,
} from '../cmsApiClient';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function htmlResponse(html = '<!doctype html><html><body>Login</body></html>', status = 200): Response {
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

describe('apiErrors / parseApiError', () => {
  it('chuẩn hóa mã lỗi tiếng Việt gọn sạch không kèm (status) lặp lại và lọc chuỗi kỹ thuật tiếng Anh', () => {
    const err400 = parseApiError(400, {
      statusCode: 400,
      message: ['title must not be empty', 'order must be an integer'],
      error: 'Bad Request',
      code: 'VALIDATION_FAILED',
    });
    expect(err400).toBeInstanceOf(CmsApiError);
    expect(err400.kind).toBe('validation');
    expect(err400.title).toBe('Dữ liệu không hợp lệ');
    expect(err400.title).not.toContain('(400)');
    expect(err400.messages).toEqual([
      'title must not be empty',
      'order must be an integer',
    ]);
    expect(err400.code).toBe('VALIDATION_FAILED');

    const err400RawReasonOnly = parseApiError(400, {
      statusCode: 400,
      message: 'Bad Request',
      error: 'Bad Request',
    });
    expect(err400RawReasonOnly.title).toBe('Dữ liệu không hợp lệ');
    expect(err400RawReasonOnly.messages).toEqual([]);
    expect(err400RawReasonOnly.message).not.toContain('Bad Request');

    const err400WithIssues = parseApiError(400, {
      statusCode: 400,
      message: 'Bad Request',
      issues: ['Cảnh 1 thiếu lời thoại', 'Cảnh 2 chưa chọn nhân vật'],
    });
    expect(err400WithIssues.messages).toEqual([
      'Cảnh 1 thiếu lời thoại',
      'Cảnh 2 chưa chọn nhân vật',
    ]);

    const err409 = parseApiError(409, {
      statusCode: 409,
      message: 'Still used by episode(s): ep_1, ep_2',
      error: 'Conflict',
    });
    expect(err409.kind).toBe('conflict');
    expect(err409.title).toBe('Dữ liệu đang được sử dụng hoặc bị trùng');
    expect(err409.title).not.toContain('(409)');
    expect(err409.messages).toEqual(['Still used by episode(s): ep_1, ep_2']);

    expect(parseApiError(401, { error: 'Unauthorized' })).toMatchObject({
      kind: 'unauthorized',
      title: 'Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập',
      messages: [],
    });
    expect(parseApiError(403, { error: 'Forbidden' })).toMatchObject({
      kind: 'forbidden',
      title: 'Bạn không có quyền thực hiện thao tác này',
      messages: [],
    });
    expect(parseApiError(404, { error: 'Not Found' })).toMatchObject({
      kind: 'not_found',
      title: 'Không tìm thấy dữ liệu yêu cầu',
      messages: [],
    });
    expect(parseApiError(423, {})).toMatchObject({
      kind: 'locked',
      title: 'Tài khoản tạm thời bị khóa',
    });
    expect(parseApiError(429, {})).toMatchObject({
      kind: 'rate_limit',
      title: 'Bạn thao tác quá nhanh, vui lòng thử lại sau',
    });
    expect(parseApiError(503, { error: 'Service Unavailable' })).toMatchObject({
      kind: 'server',
      title: 'Máy chủ đang gặp sự cố, vui lòng thử lại sau',
      messages: [],
    });

    const errNet = parseApiError(0, new TypeError('Failed to fetch'));
    expect(errNet.kind).toBe('network');
    expect(errNet.status).toBe(0);
    expect(errNet.title).toBe('Không thể kết nối tới máy chủ');
    expect(errNet.messages).toEqual([
      'Vui lòng kiểm tra kết nối mạng và thử lại.',
    ]);
    expect(errNet.message).not.toContain('Failed to fetch');
  });
});

describe('assertAllowedEndpoint & supportsSoftDeleteEndpoint', () => {
  it('chuẩn hóa đường dẫn hợp lệ bắt đầu bằng /', () => {
    expect(assertAllowedEndpoint('classes')).toBe('/classes');
    expect(assertAllowedEndpoint('/lessons/')).toBe('/lessons');
    expect(assertAllowedEndpoint('admin/lessons?active=true')).toBe(
      '/admin/lessons?active=true',
    );
    expect(assertAllowedEndpoint('/lessons/tables')).toBe('/lessons/tables');
  });

  it('chặn tất cả biến thể gọi /tables hoặc /api/tables', () => {
    const blocked = [
      '/tables',
      '/tables/',
      '/tables/classes',
      'tables',
      '/api/tables',
      '/api/tables/classes',
      '//tables',
      '/./tables',
      '/classes/../tables',
      '/%74ables',
      '/TABLES/users',
      '/tables?limit=10',
      'http://localhost:3000/api/tables/classes',
    ];

    for (const endpoint of blocked) {
      expect(() => assertAllowedEndpoint(endpoint)).toThrowError(
        ForbiddenEndpointError,
      );
    }
  });

  it('chỉ cho phép soft-delete trên đúng 5 tài nguyên hỗ trợ ở máy chủ', () => {
    expect([...SOFT_DELETE_SUPPORTED_ENDPOINTS].sort()).toEqual([
      '/bosses',
      '/characters',
      '/classes',
      '/media',
      '/story-episodes',
    ]);

    for (const supported of [
      '/characters',
      '/story-episodes/',
      'bosses',
      '/classes?active=true',
      '/media',
    ]) {
      expect(supportsSoftDeleteEndpoint(supported)).toBe(true);
    }

    for (const unsupported of ['/lessons', '/topics', '/paths', '/quizzes']) {
      expect(supportsSoftDeleteEndpoint(unsupported)).toBe(false);
    }
  });
});

describe('createCmsApiClient', () => {
  it('A5 & A9: mọi request không thuộc /admin/auth dùng credentials omit và luôn gắn Bearer token khi có', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse([{ id: 'c1', name: 'Lớp 1' }]))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: 'c2' }] }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'c3' }] }))
      .mockResolvedValueOnce(jsonResponse({ id: 'pip', name: 'Pip' }))
      .mockResolvedValueOnce(jsonResponse([{ id: 'log1' }]));

    const getAccessToken = vi.fn(() => 'secret-admin-token');
    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api/',
      getAccessToken,
      fetchImpl: fetchMock,
    });

    const list1 = await client.list<{ id: string; name: string }>('classes', {
      active: true,
      skip: undefined,
    });
    const list2 = await client.list<{ id: string }>('/lessons');
    const list3 = await client.list<{ id: string }>('/story-episodes');
    const detail = await client.get<{ id: string; name: string }>(
      '/characters',
      'pip',
    );
    const logs = await client.list<{ id: string }>('/admin/audit-logs');

    expect(list1).toEqual([{ id: 'c1', name: 'Lớp 1' }]);
    expect(list2).toEqual([{ id: 'c2' }]);
    expect(list3).toEqual([{ id: 'c3' }]);
    expect(detail).toEqual({ id: 'pip', name: 'Pip' });
    expect(logs).toEqual([{ id: 'log1' }]);

    expect(getAccessToken).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/classes?active=true',
    );
    expect(fetchMock.mock.calls[3][0]).toBe(
      'http://localhost:3000/api/characters/pip',
    );

    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('omit');
      expect(
        (init?.headers as Record<string, string> | undefined)?.Authorization,
      ).toBe('Bearer secret-admin-token');
    }
  });

  it('A9: tự động gọi onUnauthorized đúng 1 lần và retry với token mới ngay cả cho GET ngoài /admin', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ statusCode: 401, message: 'Token expired' }, 401),
      )
      .mockResolvedValueOnce(jsonResponse([{ id: 'c1', name: 'Lớp 1' }], 200))
      .mockResolvedValueOnce(
        jsonResponse({ statusCode: 401, message: 'Token expired' }, 401),
      )
      .mockResolvedValueOnce(jsonResponse({ id: 'pip', name: 'Pip' }, 200));

    const onUnauthorized = vi.fn(async () => 'fresh-token-789');
    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => 'expired-token',
      onUnauthorized,
      fetchImpl: fetchMock,
    });

    const classes = await client.list<{ id: string; name: string }>('/classes');
    const character = await client.get<{ id: string; name: string }>(
      '/characters',
      'pip',
    );

    expect(classes).toEqual([{ id: 'c1', name: 'Lớp 1' }]);
    expect(character).toEqual({ id: 'pip', name: 'Pip' });
    expect(onUnauthorized).toHaveBeenCalledTimes(2);
    expect(
      (fetchMock.mock.calls[0][1]?.headers as Record<string, string> | undefined)
        ?.Authorization,
    ).toBe('Bearer expired-token');
    expect(
      (fetchMock.mock.calls[1][1]?.headers as Record<string, string> | undefined)
        ?.Authorization,
    ).toBe('Bearer fresh-token-789');
    expect(
      (fetchMock.mock.calls[3][1]?.headers as Record<string, string> | undefined)
        ?.Authorization,
    ).toBe('Bearer fresh-token-789');
  });

  it('ném AuthRequiredError nếu thiếu token cho /admin/* hoặc lệnh ghi', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => null,
      fetchImpl: fetchMock,
    });

    await expect(client.list('/admin/audit-logs')).rejects.toThrowError(
      AuthRequiredError,
    );
    await expect(client.get('/admin/audit-logs', '1')).rejects.toThrowError(
      AuthRequiredError,
    );
    await expect(
      client.create('/classes', { title: 'Test' }),
    ).rejects.toThrowError(AuthRequiredError);
    await expect(
      client.update('/classes', '1', { title: 'Test' }),
    ).rejects.toThrowError(AuthRequiredError);
    await expect(client.softDelete('/classes', '1')).rejects.toThrowError(
      AuthRequiredError,
    );
    await expect(
      client.validate('/story-episodes', { title: 'Test' }),
    ).rejects.toThrowError(AuthRequiredError);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('A1: chặn softDelete trên /lessons, /topics, /paths, /quizzes trước khi gọi fetch và cho phép 5 endpoint hỗ trợ', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ deleted: true, deletedAt: 170001 }))
      .mockResolvedValueOnce(jsonResponse({ deleted: true, deletedAt: 170002 }))
      .mockResolvedValueOnce(jsonResponse({ deleted: true, deletedAt: 170003 }))
      .mockResolvedValueOnce(jsonResponse({ deleted: true, deletedAt: 170004 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => 'tok-123',
      fetchImpl: fetchMock,
    });

    for (const blockedEndpoint of ['/lessons', '/topics', '/paths', '/quizzes']) {
      await expect(
        client.softDelete(blockedEndpoint, 'item-1'),
      ).rejects.toThrowError(SoftDeleteUnsupportedError);
    }
    expect(fetchMock).not.toHaveBeenCalled();

    const r1 = await client.softDelete('/characters', 'pip');
    const r2 = await client.softDelete('/story-episodes', 'ep-1');
    const r3 = await client.softDelete('/bosses', 'boss-1');
    const r4 = await client.softDelete('/classes', 'class-1');
    const r5 = await client.softDelete('/media', 'media-1');

    expect(r1).toEqual({ deleted: true, deletedAt: 170001 });
    expect(r2).toEqual({ deleted: true, deletedAt: 170002 });
    expect(r3).toEqual({ deleted: true, deletedAt: 170003 });
    expect(r4).toEqual({ deleted: true, deletedAt: 170004 });
    expect(r5).toEqual({ deleted: true });

    expect(fetchMock).toHaveBeenCalledTimes(5);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.method).toBe('DELETE');
      expect(init?.credentials).toBe('omit');
      expect(
        (init?.headers as Record<string, string> | undefined)?.Authorization,
      ).toBe('Bearer tok-123');
    }
  });

  it('gửi Authorization Bearer và credentials omit cho create, update, validate', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: 'c1', title: 'Mới' }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: 'c1', title: 'Sửa' }))
      .mockResolvedValueOnce(jsonResponse({ valid: true, issues: [] }));

    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => 'tok-123',
      fetchImpl: fetchMock,
    });

    await client.create('/classes', { title: 'Mới' });
    await client.update('/classes', 'c1', { title: 'Sửa' });
    const valRes = await client.validate('/story-episodes', { title: 'Tập 1' });

    expect(valRes).toEqual({ valid: true, issues: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('omit');
      expect(
        (init?.headers as Record<string, string> | undefined)?.Authorization,
      ).toBe('Bearer tok-123');
    }

    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('PATCH');
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://localhost:3000/api/story-episodes/validate',
    );
    expect(fetchMock.mock.calls[2][1]?.method).toBe('POST');
  });

  it('A11: ném CmsApiError khi máy chủ trả về 200 text/html hoặc JSON sai cấu trúc cho list, softDelete, validate', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(htmlResponse())
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(htmlResponse())
      .mockResolvedValueOnce(jsonResponse(['not-an-object']))
      .mockResolvedValueOnce(htmlResponse())
      .mockResolvedValueOnce(jsonResponse({ issues: [] }));

    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => 'tok-123',
      fetchImpl: fetchMock,
    });

    await expect(client.list('/classes')).rejects.toMatchObject({
      name: 'CmsApiError',
      status: 200,
      kind: 'server',
      title: 'Phản hồi từ máy chủ không đúng định dạng dữ liệu',
    });
    await expect(client.list('/classes')).rejects.toThrowError(CmsApiError);

    await expect(client.softDelete('/classes', 'c1')).rejects.toMatchObject({
      name: 'CmsApiError',
      status: 200,
      kind: 'server',
      title: 'Phản hồi từ máy chủ không đúng định dạng dữ liệu',
    });
    await expect(client.softDelete('/classes', 'c1')).rejects.toThrowError(
      CmsApiError,
    );

    await expect(
      client.validate('/story-episodes', { title: 'Tập 1' }),
    ).rejects.toMatchObject({
      name: 'CmsApiError',
      status: 200,
      kind: 'server',
      title: 'Phản hồi từ máy chủ không đúng định dạng dữ liệu',
    });
    await expect(
      client.validate('/story-episodes', { title: 'Tập 1' }),
    ).rejects.toThrowError(CmsApiError);
  });

  it('ném CmsApiError nếu sau refresh vẫn lỗi 401 hoặc fetch gặp lỗi mạng', async () => {
    const fetch401Mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ statusCode: 401, message: 'Unauthorized' }, 401),
      );
    const onUnauthorized = vi.fn(async () => 'new-token');

    const client401 = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => 'old-token',
      onUnauthorized,
      fetchImpl: fetch401Mock,
    });

    await expect(client401.list('/admin/audit-logs')).rejects.toMatchObject({
      name: 'CmsApiError',
      status: 401,
      kind: 'unauthorized',
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetch401Mock).toHaveBeenCalledTimes(2);

    const networkFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    const netClient = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => null,
      fetchImpl: networkFetch,
    });

    await expect(netClient.list('/classes')).rejects.toMatchObject({
      name: 'CmsApiError',
      status: 0,
      kind: 'network',
      title: 'Không thể kết nối tới máy chủ',
      messages: ['Vui lòng kiểm tra kết nối mạng và thử lại.'],
    });
  });

  it('chặn gọi /tables trước khi gửi request mạng', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = createCmsApiClient({
      baseUrl: 'http://localhost:3000/api',
      getAccessToken: () => 'tok',
      fetchImpl: fetchMock,
    });

    await expect(client.list('/tables/classes')).rejects.toThrowError(
      ForbiddenEndpointError,
    );
    await expect(client.create('/api/tables', {})).rejects.toThrowError(
      ForbiddenEndpointError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
