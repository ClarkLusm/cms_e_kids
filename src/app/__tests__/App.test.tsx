import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { CmsApiError } from '../../api/apiErrors';
import type { CmsApiClient } from '../../api/cmsApiClient';
import type { AdminAuthClient, AdminAuthSession } from '../../auth/adminAuthClient';

function createMockApiClient(overrides: Partial<CmsApiClient> = {}): CmsApiClient {
  return {
    list: vi.fn().mockResolvedValue([
      { id: 'grade_1', code: 'G1', name: 'Lớp 1', gradeLevel: 1, sortOrder: 1, isActive: true },
    ]),
    get: vi.fn().mockRejectedValue(
      new CmsApiError({
        status: 404,
        kind: 'not_found',
        title: 'Không tìm thấy dữ liệu yêu cầu',
        messages: [],
      }),
    ),
    create: vi.fn().mockResolvedValue({
      id: 'grade_2',
      code: 'G2',
      name: 'Lớp 2',
      gradeLevel: 2,
      sortOrder: 2,
      isActive: true,
    }),
    update: vi.fn().mockResolvedValue({}),
    softDelete: vi.fn().mockResolvedValue({ deleted: true, deletedAt: 1700000000000 }),
    validate: vi.fn().mockResolvedValue({ valid: true, issues: [] }),
    ...overrides,
  };
}

describe('App', () => {
  it('hiển thị màn đăng nhập khi chưa có phiên, gắn CRUD theo quyền dấu hai chấm (A14/A15) và đăng xuất', async () => {
    const user = userEvent.setup();
    const session: AdminAuthSession = {
      accessToken: 'jwt-token-1',
      admin: {
        id: 'admin-1',
        email: 'owner@ekids.vn',
        roles: ['Chủ sở hữu'],
        permissions: ['classes:read', 'classes:write', 'lessons:read'],
      },
    };

    const authClient: AdminAuthClient = {
      refresh: vi.fn().mockRejectedValue(
        new CmsApiError({
          status: 401,
          kind: 'unauthorized',
          title: 'Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập',
          messages: [],
        }),
      ),
      login: vi.fn().mockResolvedValue(session),
      logout: vi.fn().mockResolvedValue(undefined),
    };
    const apiClient = createMockApiClient();

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email quản trị'), 'owner@ekids.vn');
    await user.type(screen.getByLabelText('Mật khẩu'), 'secret-pass');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByRole('heading', { name: 'Lớp học' })).toBeInTheDocument();
    expect(screen.getByText('owner@ekids.vn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tạo mới' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Sửa Lớp 1' })).toBeInTheDocument();

    // Chuyển sang "Bài học" chỉ có lessons:read (không có lessons:write) -> ẩn nút ghi/ẩn
    await user.click(screen.getByRole('button', { name: 'Bài học' }));
    expect(await screen.findByRole('heading', { name: 'Bài học' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo mới' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(authClient.logout).toHaveBeenCalledWith('jwt-token-1');
    });
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });

  it('A7: giữ nguyên form đang soạn khi làm mới phiên lỗi 503 và khi 401 hiện hộp thoại đăng nhập lại phủ lên', async () => {
    const user = userEvent.setup();
    const initialSession: AdminAuthSession = {
      accessToken: 'jwt-initial',
      admin: {
        id: 'admin-1',
        email: 'editor@ekids.vn',
        roles: ['Biên tập'],
        permissions: ['classes:read', 'classes:write'],
      },
    };
    const refreshedSession: AdminAuthSession = {
      accessToken: 'jwt-relogged',
      admin: initialSession.admin,
    };

    const refreshMock = vi
      .fn<AdminAuthClient['refresh']>()
      .mockResolvedValueOnce(initialSession)
      .mockRejectedValueOnce(
        new CmsApiError({
          status: 503,
          kind: 'server',
          title: 'Máy chủ đang gặp sự cố, vui lòng thử lại sau',
          messages: [],
        }),
      )
      .mockRejectedValueOnce(
        new CmsApiError({
          status: 401,
          kind: 'unauthorized',
          title: 'Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập',
          messages: [],
        }),
      );

    const authClient: AdminAuthClient = {
      refresh: refreshMock,
      login: vi.fn().mockResolvedValue(refreshedSession),
      logout: vi.fn().mockResolvedValue(undefined),
    };

    // Dùng fetch thật qua createCmsApiClient mặc định trong CmsShell:
    // Lần 1: list /classes -> 200
    // Lần 2: GET /classes/grade_9 khi bấm Lưu -> 401 -> kích hoạt refresh (503) -> giữ nguyên form
    // Lần 3: GET /classes/grade_9 khi bấm Lưu tiếp -> 401 -> kích hoạt refresh (401) -> mở dialog reauth nhưng giữ form
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ id: 'grade_1', code: 'G1', name: 'Lớp 1', sortOrder: 1 }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;

    try {
      render(<App authClient={authClient} apiBaseUrl="http://localhost:3000/api" />);

      await screen.findByRole('button', { name: 'Tạo mới' });
      await user.click(screen.getByRole('button', { name: 'Tạo mới' }));

      await user.type(screen.getByLabelText(/Mã lớp/), 'grade_9');
      await user.type(screen.getByLabelText(/Code/), 'G9');
      await user.type(screen.getByLabelText(/Tên lớp/), 'Lớp đang soạn dở');

      // Bấm Lưu -> API trả 401 -> refresh gặp 503 -> KHÔNG đăng xuất, KHÔNG mất form
      await user.click(screen.getByRole('button', { name: 'Lưu' }));

      expect(
        await screen.findByText(/Nội dung đang soạn vẫn được giữ nguyên/i),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp đang soạn dở');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Bấm Lưu lần nữa -> API trả 401 -> refresh gặp 401 -> mở hộp thoại đăng nhập lại nhưng form vẫn còn bên dưới
      await user.click(screen.getByRole('button', { name: 'Lưu' }));

      const dialog = await screen.findByRole('dialog', {
        name: 'Đăng nhập lại để tiếp tục',
      });
      expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp đang soạn dở');

      await user.type(within(dialog).getByLabelText('Email quản trị'), 'editor@ekids.vn');
      await user.type(within(dialog).getByLabelText('Mật khẩu'), 'secret');
      await user.click(within(dialog).getByRole('button', { name: 'Đăng nhập' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp đang soạn dở');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('A8: hiển thị thông báo lỗi và nút thử lại khi đăng xuất gặp lỗi máy chủ', async () => {
    const user = userEvent.setup();
    const session: AdminAuthSession = {
      accessToken: 'jwt-1',
      admin: {
        id: 'admin-1',
        email: 'owner@ekids.vn',
        roles: ['Chủ sở hữu'],
        permissions: ['classes:read'],
      },
    };

    const authClient: AdminAuthClient = {
      refresh: vi.fn().mockResolvedValue(session),
      login: vi.fn().mockResolvedValue(session),
      logout: vi
        .fn()
        .mockRejectedValueOnce(
          new CmsApiError({
            status: 500,
            kind: 'server',
            title: 'Máy chủ đang gặp sự cố, vui lòng thử lại sau',
            messages: [],
          }),
        )
        .mockResolvedValueOnce(undefined),
    };
    const apiClient = createMockApiClient();

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await screen.findByRole('button', { name: 'Đăng xuất' });
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    expect(
      await screen.findByText(/Máy chủ chưa đăng xuất được/i),
    ).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: 'Thử đăng xuất lại' });
    await user.click(retryBtn);

    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });
});
