import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { CmsApiError, parseApiError } from '../../api/apiErrors';
import type { CmsApiClient } from '../../api/cmsApiClient';
import type { AdminAuthClient, AdminAuthSession } from '../../auth/adminAuthClient';

const ADMIN_SESSION_V1: AdminAuthSession = {
  accessToken: 'expired-access-token',
  admin: {
    id: 'admin-1',
    email: 'owner@ekids.vn',
    roles: ['Chủ sở hữu'],
    permissions: ['*'],
  },
};

const ADMIN_SESSION_V2: AdminAuthSession = {
  accessToken: 'fresh-access-token',
  admin: ADMIN_SESSION_V1.admin,
};

function createCmsApiStub() {
  const classes = [
    {
      id: 'grade_1',
      code: 'G1',
      name: 'Lớp 1',
      gradeLevel: 1,
      description: 'Mô tả lớp 1',
      ageMin: 6,
      ageMax: 7,
      sortOrder: 1,
      isActive: true,
      updatedAt: 1700000000000,
      deletedAt: null,
    },
  ];
  const characters = [
    {
      id: 'bubu',
      version: 2,
      sortOrder: 1,
      dataJson: JSON.stringify({ id: 'bubu', name: 'Bubu' }),
      updatedAt: 1700000000000,
      deletedAt: 1700000001000,
    },
  ];

  const updateSpy = vi.fn().mockImplementation(async (endpoint: string, id: string, payload: Record<string, unknown>) => {
    if (endpoint === '/characters') {
      return {
        ...characters[0],
        ...payload,
        id,
        version: 3,
        deletedAt: null,
      };
    }
    return {
      ...classes[0],
      ...payload,
      id,
    };
  });

  const apiClient: CmsApiClient = {
    list: vi.fn().mockImplementation(async (endpoint: string) => {
      if (endpoint === '/characters') return characters;
      if (endpoint === '/classes') return classes;
      return [];
    }) as unknown as CmsApiClient['list'],
    get: vi.fn().mockRejectedValue(
      new CmsApiError({
        status: 404,
        kind: 'not_found',
        title: 'Không tìm thấy dữ liệu yêu cầu',
        messages: [],
      }),
    ) as unknown as CmsApiClient['get'],
    create: vi.fn().mockResolvedValue({}) as unknown as CmsApiClient['create'],
    update: updateSpy as unknown as CmsApiClient['update'],
    softDelete: vi.fn().mockResolvedValue({ deleted: true, deletedAt: Date.now() }),
    validate: vi.fn().mockResolvedValue({ valid: true, issues: [] }),
  };

  return { apiClient, updateSpy };
}

describe('Review vòng 3 — Phần A (CMS)', () => {
  it('Mục 1a: logout nhận 401 (access token hết hạn, cookie refresh còn) phải refresh rồi logout lại bằng token mới', async () => {
    const user = userEvent.setup();
    const { apiClient } = createCmsApiStub();

    const refreshMock = vi
      .fn<AdminAuthClient['refresh']>()
      .mockResolvedValueOnce(ADMIN_SESSION_V1)
      .mockResolvedValueOnce(ADMIN_SESSION_V2);

    const logoutMock = vi
      .fn<AdminAuthClient['logout']>()
      .mockRejectedValueOnce(parseApiError(401, { statusCode: 401, message: 'Token expired' }))
      .mockResolvedValueOnce(undefined);

    const authClient: AdminAuthClient = {
      refresh: refreshMock,
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V2),
      logout: logoutMock,
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await screen.findByRole('button', { name: 'Đăng xuất' });
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(logoutMock).toHaveBeenNthCalledWith(1, 'expired-access-token');
      expect(logoutMock).toHaveBeenNthCalledWith(2, 'fresh-access-token');
    });

    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });

  it('Mục 1b: logout nhận 401 -> refresh lỗi 503 phải giữ phiên, báo chưa đăng xuất được và cho thử lại', async () => {
    const user = userEvent.setup();
    const { apiClient } = createCmsApiStub();

    const refreshMock = vi
      .fn<AdminAuthClient['refresh']>()
      .mockResolvedValueOnce(ADMIN_SESSION_V1)
      .mockRejectedValueOnce(parseApiError(503, {}));

    const logoutMock = vi
      .fn<AdminAuthClient['logout']>()
      .mockRejectedValueOnce(parseApiError(401, { statusCode: 401, message: 'Token expired' }))
      .mockResolvedValueOnce(undefined);

    const authClient: AdminAuthClient = {
      refresh: refreshMock,
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V2),
      logout: logoutMock,
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await screen.findByRole('button', { name: 'Đăng xuất' });
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    // Phải giữ nguyên màn CMS và báo máy chủ chưa đăng xuất được + nút thử lại
    expect(await screen.findByRole('alert')).toHaveTextContent(/máy chủ chưa đăng xuất được/i);
    expect(screen.getByRole('button', { name: 'Thử đăng xuất lại' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).not.toBeInTheDocument();

    // Thử lại -> thành công -> về màn đăng nhập
    await user.click(screen.getByRole('button', { name: 'Thử đăng xuất lại' }));
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });

  it('Mục 1c: logout nhận 401 -> refresh trả 401/403 thì xóa phiên và coi như đã đăng xuất', async () => {
    const user = userEvent.setup();
    const { apiClient } = createCmsApiStub();

    const refreshMock = vi
      .fn<AdminAuthClient['refresh']>()
      .mockResolvedValueOnce(ADMIN_SESSION_V1)
      .mockRejectedValueOnce(parseApiError(401, { statusCode: 401, message: 'Refresh expired' }));

    const logoutMock = vi
      .fn<AdminAuthClient['logout']>()
      .mockRejectedValueOnce(parseApiError(401, { statusCode: 401, message: 'Access expired' }));

    const authClient: AdminAuthClient = {
      refresh: refreshMock,
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V2),
      logout: logoutMock,
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await screen.findByRole('button', { name: 'Đăng xuất' });
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(logoutMock).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });

  it('Mục 2: cảnh báo chuyển tab chưa lưu phải tự tắt sau khi bấm Lưu hoặc trả form về như cũ', async () => {
    const user = userEvent.setup();
    const { apiClient } = createCmsApiStub();
    const authClient: AdminAuthClient = {
      refresh: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      logout: vi.fn().mockResolvedValue(undefined),
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    // Ca 1: sửa form -> bấm tab khác (hiện cảnh báo) -> trả về giá trị cũ -> cảnh báo tự tắt
    await user.click(await screen.findByRole('button', { name: 'Sửa Lớp 1' }));
    const nameInput = screen.getByLabelText(/Tên lớp/);
    await user.type(nameInput, ' mới');
    await user.click(screen.getByRole('button', { name: 'Bài học' }));
    expect(screen.getByText(/chuyển mục sẽ làm mất/i)).toBeInTheDocument();

    await user.clear(nameInput);
    await user.type(nameInput, 'Lớp 1');
    await waitFor(() => {
      expect(screen.queryByText(/chuyển mục sẽ làm mất/i)).not.toBeInTheDocument();
    });

    // Ca 2: sửa form -> bấm tab khác (hiện cảnh báo) -> bấm Lưu -> cảnh báo phải tự tắt
    await user.type(nameInput, ' cập nhật');
    await user.click(screen.getByRole('button', { name: 'Bài học' }));
    expect(screen.getByText(/chuyển mục sẽ làm mất/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Đã lưu thành công.');
    });
    expect(screen.queryByText(/chuyển mục sẽ làm mất/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Bỏ thay đổi và chuyển mục' }),
    ).not.toBeInTheDocument();
  });

  it('Mục 3: sửa nhân vật đang ẩn rồi nhấn Enter hai lần không được bỏ qua hộp xác nhận hiện lại', async () => {
    const user = userEvent.setup();
    const { apiClient, updateSpy } = createCmsApiStub();
    const authClient: AdminAuthClient = {
      refresh: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      logout: vi.fn().mockResolvedValue(undefined),
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await user.click(await screen.findByRole('button', { name: 'Nhân vật truyện' }));
    await user.click(await screen.findByLabelText('Hiện mục đã ẩn'));
    await user.click(await screen.findByRole('button', { name: 'Sửa bubu' }));

    const form = screen.getByRole('button', { name: 'Lưu và hiện lại' }).closest('form');
    expect(form).not.toBeNull();

    // Enter lần 1 -> mở hộp xác nhận
    fireEvent.submit(form!);
    expect(await screen.findByText(/đồng thời hiện lại bản ghi/i)).toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();

    // Enter lần 2 -> KHÔNG được gửi PATCH
    fireEvent.submit(form!);
    await Promise.resolve();
    expect(updateSpy).not.toHaveBeenCalled();

    // Chỉ khi bấm nút "Xác nhận lưu và hiện lại" mới gửi PATCH
    await user.click(screen.getByRole('button', { name: 'Xác nhận lưu và hiện lại' }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('Mục 4b: "Thử đăng xuất lại" khi form đang soạn dở cũng phải hỏi xác nhận', async () => {
    const user = userEvent.setup();
    const { apiClient } = createCmsApiStub();
    const logoutMock = vi
      .fn<AdminAuthClient['logout']>()
      .mockRejectedValueOnce(parseApiError(503, {}))
      .mockResolvedValueOnce(undefined);
    const authClient: AdminAuthClient = {
      refresh: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      logout: logoutMock,
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    // Đăng xuất lỗi khi form còn sạch, sau đó mới sửa form
    await user.click(await screen.findByRole('button', { name: 'Đăng xuất' }));
    const retryButton = await screen.findByRole('button', { name: 'Thử đăng xuất lại' });
    await user.click(screen.getByRole('button', { name: 'Sửa Lớp 1' }));
    await user.type(screen.getByLabelText(/Tên lớp/), ' đang soạn');

    await user.click(retryButton);
    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/đăng xuất sẽ làm mất/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp 1 đang soạn');

    await user.click(screen.getByRole('button', { name: 'Bỏ thay đổi và đăng xuất' }));
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
    expect(logoutMock).toHaveBeenCalledTimes(2);
  });

  it('Mục 4: bấm Đăng xuất khi form đang soạn dở phải hỏi xác nhận, xác nhận mới gọi logout', async () => {
    const user = userEvent.setup();
    const { apiClient } = createCmsApiStub();
    const logoutMock = vi.fn<AdminAuthClient['logout']>().mockResolvedValue(undefined);
    const authClient: AdminAuthClient = {
      refresh: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      login: vi.fn().mockResolvedValue(ADMIN_SESSION_V1),
      logout: logoutMock,
    };

    render(
      <App
        authClient={authClient}
        apiClient={apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await user.click(await screen.findByRole('button', { name: 'Sửa Lớp 1' }));
    await user.type(screen.getByLabelText(/Tên lớp/), ' đang soạn');

    // Bấm Đăng xuất -> phải hỏi xác nhận, chưa gọi logout
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(logoutMock).not.toHaveBeenCalled();
    expect(screen.getByText(/đăng xuất sẽ làm mất/i)).toBeInTheDocument();

    // Chọn ở lại biểu mẫu -> vẫn giữ nguyên nội dung đang soạn
    await user.click(screen.getByRole('button', { name: 'Ở lại biểu mẫu' }));
    expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp 1 đang soạn');

    // Bấm Đăng xuất lại và xác nhận bỏ thay đổi
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await user.click(screen.getByRole('button', { name: 'Bỏ thay đổi và đăng xuất' }));

    await waitFor(() => {
      expect(logoutMock).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });
});
