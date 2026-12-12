import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseApiError } from '../../api/apiErrors';
import type { AdminAuthClient, AdminAuthSession } from '../adminAuthClient';
import { AdminLoginScreen } from '../AdminLoginScreen';
import { AuthProvider } from '../AuthContext';
import { useAuth } from '../useAuth';

function createMockAuthClient(
  overrides: Partial<AdminAuthClient> = {},
): AdminAuthClient {
  return {
    login: vi.fn(),
    refresh: vi.fn().mockRejectedValue(parseApiError(401, {})),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function SessionProbe() {
  const {
    admin,
    accessToken,
    isBootstrapping,
    reauthRequired,
    sessionWarning,
    authNotice,
    hasPermission,
    refreshSession,
    logout,
  } = useAuth();

  return (
    <div>
      <span data-testid="boot">{String(isBootstrapping)}</span>
      <span data-testid="email">{admin?.email ?? 'none'}</span>
      <span data-testid="token">{accessToken ?? 'none'}</span>
      <span data-testid="reauth">{String(reauthRequired)}</span>
      <span data-testid="warning">{sessionWarning ?? 'none'}</span>
      <span data-testid="notice">{authNotice ?? 'none'}</span>
      <span data-testid="perm-write">
        {String(hasPermission('lessons:write'))}
      </span>
      <button type="button" onClick={() => void refreshSession()}>
        Làm mới phiên
      </button>
      <button type="button" onClick={() => void logout()}>
        Đăng xuất
      </button>
    </div>
  );
}

describe('AuthProvider & AdminLoginScreen', () => {
  const originalLocksDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'locks',
  );

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    if (originalLocksDescriptor) {
      Object.defineProperty(navigator, 'locks', originalLocksDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>).locks;
    }
  });

  it('A6: trong StrictMode chỉ gọi refresh đúng 1 lần và sử dụng navigator.locks.request khi có sẵn', async () => {
    const restoredSession: AdminAuthSession = {
      accessToken: 'strict-jwt',
      admin: {
        id: '1',
        email: 'boss@ekids.vn',
        roles: ['super_admin'],
        permissions: ['lessons:write'],
      },
    };

    const requestLock = vi.fn(
      async (_name: string, callback: () => Promise<AdminAuthSession>) =>
        callback(),
    );
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: requestLock },
    });

    const authClient = createMockAuthClient({
      refresh: vi.fn().mockResolvedValue(restoredSession),
    });

    render(
      <StrictMode>
        <AuthProvider
          authClient={authClient}
          apiBaseUrl="http://localhost:3000/api"
        >
          <SessionProbe />
        </AuthProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('boot')).toHaveTextContent('false');
    });

    expect(authClient.refresh).toHaveBeenCalledTimes(1);
    expect(requestLock).toHaveBeenCalledTimes(1);
    expect(requestLock).toHaveBeenCalledWith(
      'ekids-cms-auth-refresh',
      expect.any(Function),
    );
    expect(screen.getByTestId('email')).toHaveTextContent('boss@ekids.vn');
    expect(screen.getByTestId('token')).toHaveTextContent('strict-jwt');
    expect(screen.getByTestId('perm-write')).toHaveTextContent('true');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('A7: giữ nguyên phiên và hiện sessionWarning khi refresh gặp 503/mất mạng; bật reauthRequired khi gặp 401', async () => {
    const initialSession: AdminAuthSession = {
      accessToken: 'active-jwt',
      admin: {
        id: '2',
        email: 'editor@ekids.vn',
        roles: ['editor'],
        permissions: ['lessons:write'],
      },
    };

    const refreshMock = vi
      .fn<AdminAuthClient['refresh']>()
      .mockResolvedValueOnce(initialSession)
      .mockRejectedValueOnce(parseApiError(503, {}))
      .mockRejectedValueOnce(parseApiError(0, new TypeError('Failed to fetch')))
      .mockRejectedValueOnce(parseApiError(401, {}));

    const authClient = createMockAuthClient({ refresh: refreshMock });
    const user = userEvent.setup();

    render(
      <AuthProvider
        authClient={authClient}
        apiBaseUrl="http://localhost:3000/api"
      >
        <SessionProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('token')).toHaveTextContent('active-jwt');
    });

    // 503: không xóa phiên, không bật reauthRequired, hiện sessionWarning
    await user.click(screen.getByRole('button', { name: 'Làm mới phiên' }));
    await waitFor(() => {
      expect(screen.getByTestId('warning')).toHaveTextContent(
        'Không thể làm mới phiên do máy chủ tạm bận hoặc mất kết nối. Nội dung đang soạn vẫn được giữ nguyên.',
      );
    });
    expect(screen.getByTestId('email')).toHaveTextContent('editor@ekids.vn');
    expect(screen.getByTestId('token')).toHaveTextContent('active-jwt');
    expect(screen.getByTestId('reauth')).toHaveTextContent('false');

    // Mất mạng (status 0): vẫn giữ nguyên phiên
    await user.click(screen.getByRole('button', { name: 'Làm mới phiên' }));
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByTestId('email')).toHaveTextContent('editor@ekids.vn');
    expect(screen.getByTestId('token')).toHaveTextContent('active-jwt');
    expect(screen.getByTestId('reauth')).toHaveTextContent('false');

    // 401: xóa token và bật reauthRequired
    await user.click(screen.getByRole('button', { name: 'Làm mới phiên' }));
    await waitFor(() => {
      expect(screen.getByTestId('reauth')).toHaveTextContent('true');
    });
    expect(screen.getByTestId('email')).toHaveTextContent('none');
    expect(screen.getByTestId('token')).toHaveTextContent('none');
  });

  it('A8: logout hủy refresh đang chạy (kể cả resolve trễ không khôi phục phiên) và hiện authNotice nếu máy chủ báo lỗi', async () => {
    const initialSession: AdminAuthSession = {
      accessToken: 'initial-jwt',
      admin: {
        id: '3',
        email: 'admin@ekids.vn',
        roles: ['admin'],
        permissions: ['lessons:write'],
      },
    };

    let resolveLateRefresh!: (value: AdminAuthSession) => void;
    let capturedSignal: AbortSignal | undefined;

    const refreshMock = vi
      .fn<AdminAuthClient['refresh']>()
      .mockResolvedValueOnce(initialSession)
      .mockImplementationOnce((signal?: AbortSignal) => {
        capturedSignal = signal;
        return new Promise<AdminAuthSession>((resolve) => {
          resolveLateRefresh = resolve;
        });
      });

    const logoutMock = vi
      .fn<AdminAuthClient['logout']>()
      .mockRejectedValueOnce(parseApiError(503, {}))
      .mockResolvedValueOnce(undefined);

    const authClient = createMockAuthClient({
      refresh: refreshMock,
      logout: logoutMock,
    });
    const user = userEvent.setup();

    render(
      <AuthProvider
        authClient={authClient}
        apiBaseUrl="http://localhost:3000/api"
      >
        <SessionProbe />
        <AdminLoginScreen />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('token')).toHaveTextContent('initial-jwt');
    });

    // Bắt đầu refresh đang chờ xử lý
    await user.click(screen.getByRole('button', { name: 'Làm mới phiên' }));
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(2);
    });
    expect(capturedSignal?.aborted).toBe(false);

    // Đăng xuất ngay khi refresh chưa xong -> máy chủ trả 503 -> KHÔNG báo đã đăng xuất
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Máy chủ chưa đăng xuất được. Phiên đăng nhập vẫn còn hiệu lực trên máy chủ nếu tải lại trang. Vui lòng thử lại.',
      );
    });
    expect(capturedSignal?.aborted).toBe(true);
    expect(logoutMock).toHaveBeenCalledWith('initial-jwt');
    expect(screen.getByTestId('token')).toHaveTextContent('initial-jwt');

    // Refresh cũ resolve trễ tuyệt đối không được ghi đè thành zombie-jwt
    await act(async () => {
      resolveLateRefresh({
        accessToken: 'zombie-jwt',
        admin: initialSession.admin,
      });
      await Promise.resolve();
    });

    expect(screen.getByTestId('token')).toHaveTextContent('initial-jwt');

    // Thử đăng xuất lại thành công -> xóa phiên sạch
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await waitFor(() => {
      expect(screen.getByTestId('token')).toHaveTextContent('none');
      expect(screen.getByTestId('email')).toHaveTextContent('none');
    });
  });

  it('A16: hiển thị địa chỉ máy chủ, không lộ chữ kỹ thuật (HttpOnly/localStorage/đường dẫn API) và validate input trống', async () => {
    const authClient = createMockAuthClient();
    const user = userEvent.setup();

    render(
      <AuthProvider
        authClient={authClient}
        apiBaseUrl="https://cms-api.ekids.vn/api/"
      >
        <AdminLoginScreen />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(authClient.refresh).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('https://cms-api.ekids.vn/api')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Phiên đăng nhập được bảo vệ tự động trên máy chủ để bảo đảm an toàn.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/HttpOnly/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/localStorage/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/\/api\/admin\/auth\/login/i),
    ).not.toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: 'Đăng nhập' });
    await user.click(submitBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Vui lòng nhập email và mật khẩu.',
    );
    expect(authClient.login).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Email quản trị'), 'admin@ekids.vn');
    await user.click(submitBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Vui lòng nhập mật khẩu.',
    );
    expect(authClient.login).not.toHaveBeenCalled();
  });

  it('vô hiệu hóa nút khi đang đăng nhập và gọi onSuccess khi thành công', async () => {
    let resolveLogin!: (value: AdminAuthSession) => void;
    const pendingLogin = new Promise<AdminAuthSession>((resolve) => {
      resolveLogin = resolve;
    });

    const authClient = createMockAuthClient({
      login: vi.fn(() => pendingLogin),
    });
    const onSuccess = vi.fn();
    const user = userEvent.setup();

    render(
      <AuthProvider
        authClient={authClient}
        apiBaseUrl="http://localhost:3000/api"
      >
        <AdminLoginScreen onSuccess={onSuccess} />
        <SessionProbe />
      </AuthProvider>,
    );

    await user.type(screen.getByLabelText('Email quản trị'), '  admin@ekids.vn ');
    await user.type(screen.getByLabelText('Mật khẩu'), 'MatKhau123');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    const loadingBtn = screen.getByRole('button', {
      name: 'Đang đăng nhập...',
    });
    expect(loadingBtn).toBeDisabled();

    resolveLogin({
      accessToken: 'mem-token',
      admin: {
        id: '10',
        email: 'admin@ekids.vn',
        roles: ['admin'],
        permissions: ['lessons:write'],
      },
    });

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('token')).toHaveTextContent('mem-token');
    expect(screen.getByTestId('perm-write')).toHaveTextContent('true');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it.each([
    {
      status: 401,
      expected: 'Email hoặc mật khẩu không đúng.',
    },
    {
      status: 423,
      expected:
        'Tài khoản tạm thời bị khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau.',
    },
    {
      status: 429,
      expected: 'Quá nhiều lần thử đăng nhập. Vui lòng đợi một lát rồi thử lại.',
    },
    {
      status: 404,
      expected: 'Máy chủ hiện chưa mở tính năng đăng nhập quản trị.',
    },
    {
      status: 501,
      expected: 'Máy chủ hiện chưa mở tính năng đăng nhập quản trị.',
    },
    {
      status: 0,
      expected:
        'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
    },
  ])(
    'hiển thị thông báo tiếng Việt thân thiện cho lỗi HTTP $status',
    async ({ status, expected }) => {
      const authClient = createMockAuthClient({
        login: vi.fn().mockRejectedValue(parseApiError(status, {})),
      });
      const user = userEvent.setup();

      render(
        <AuthProvider
          authClient={authClient}
          apiBaseUrl="http://localhost:3000/api"
        >
          <AdminLoginScreen />
        </AuthProvider>,
      );

      await user.type(screen.getByLabelText('Email quản trị'), 'admin@ekids.vn');
      await user.type(screen.getByLabelText('Mật khẩu'), 'wrong-pass');
      await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(expected);
      expect(alert.textContent).not.toContain('/api/admin/auth/login');
    },
  );
});
