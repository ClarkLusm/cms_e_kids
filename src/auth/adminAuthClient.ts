import { CmsApiError, parseApiError } from '../api/apiErrors';
import { normalizeApiBaseUrl } from '../config/env';

export interface AdminUser {
  id: string;
  email: string;
  name?: string;
  roles: string[];
  permissions: string[];
}

export interface AdminAuthSession {
  accessToken: string;
  admin: AdminUser;
}

export interface AdminAuthClient {
  login(email: string, password: string): Promise<AdminAuthSession>;
  refresh(signal?: AbortSignal): Promise<AdminAuthSession>;
  logout(accessToken?: string | null): Promise<void>;
}

export interface CreateAdminAuthClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

function createInvalidAuthResponseError(status: number): CmsApiError {
  return new CmsApiError({
    status,
    kind: 'server',
    title: 'Phản hồi từ máy chủ không đúng định dạng dữ liệu',
    messages: [
      'Máy chủ không trả về dữ liệu JSON hợp lệ. Vui lòng kiểm tra lại địa chỉ máy chủ.',
    ],
  });
}

async function readErrorBody(res: Response): Promise<unknown> {
  if (res.status === 204) {
    return null;
  }

  const text = await res.text();
  if (!text.trim()) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function readStrictJsonBody(
  res: Response,
  allowEmptySuccess: boolean,
): Promise<unknown> {
  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('text/html')) {
    throw createInvalidAuthResponseError(res.status);
  }

  const text = await res.text();
  if (!text.trim()) {
    if (allowEmptySuccess) {
      return null;
    }
    throw createInvalidAuthResponseError(res.status);
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw createInvalidAuthResponseError(res.status);
  }
}

function normalizeAdminUser(raw: unknown): AdminUser | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const roles = Array.isArray(record.roles)
    ? record.roles.map((role) => String(role))
    : typeof record.role === 'string' && record.role.trim().length > 0
      ? [record.role.trim()]
      : [];

  const permissions = Array.isArray(record.permissions)
    ? record.permissions.map((perm) => String(perm))
    : [];

  return {
    id: record.id !== undefined && record.id !== null ? String(record.id) : '',
    email:
      typeof record.email === 'string'
        ? record.email
        : String(record.email ?? ''),
    name: typeof record.name === 'string' ? record.name : undefined,
    roles,
    permissions,
  };
}

function parseAuthSession(body: unknown, status: number): AdminAuthSession {
  const root =
    body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    'data' in body &&
    (body as Record<string, unknown>).data &&
    typeof (body as Record<string, unknown>).data === 'object' &&
    !Array.isArray((body as Record<string, unknown>).data)
      ? ((body as Record<string, unknown>).data as Record<string, unknown>)
      : body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;

  if (!root) {
    throw createInvalidAuthResponseError(status || 500);
  }

  const rawToken =
    typeof root.accessToken === 'string'
      ? root.accessToken
      : typeof root.access_token === 'string'
        ? root.access_token
        : '';

  const accessToken = rawToken.trim();
  const admin = normalizeAdminUser(root.admin ?? root.user);

  if (!accessToken || !admin) {
    throw new CmsApiError({
      status: status || 500,
      kind: 'server',
      title: 'Phản hồi xác thực từ máy chủ không hợp lệ',
      messages: ['Phản hồi xác thực thiếu thông tin phiên đăng nhập.'],
    });
  }

  return {
    accessToken,
    admin,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

/**
 * Tạo client gọi nhóm endpoint xác thực `/api/admin/auth/*` với `credentials: 'include'`.
 */
export function createAdminAuthClient(
  options: CreateAdminAuthClientOptions,
): AdminAuthClient {
  const baseUrl = normalizeApiBaseUrl(options.baseUrl);
  const fetchFn: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  async function postAuth(
    path: string,
    init: {
      body?: Record<string, unknown>;
      accessToken?: string | null;
      signal?: AbortSignal;
      allowEmptySuccess?: boolean;
    } = {},
  ): Promise<{ status: number; body: unknown }> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const token = init.accessToken?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let res: Response;
    try {
      const requestInit: RequestInit = {
        method: 'POST',
        credentials: 'include',
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      };
      if (init.signal) {
        requestInit.signal = init.signal;
      }
      res = await fetchFn(`${baseUrl}${path}`, requestInit);
    } catch (error) {
      if (init.signal?.aborted || isAbortError(error)) {
        throw error;
      }
      throw parseApiError(0, error);
    }

    if (!res.ok) {
      const errorBody = await readErrorBody(res);
      throw parseApiError(res.status, errorBody);
    }

    const body = await readStrictJsonBody(
      res,
      Boolean(init.allowEmptySuccess),
    );
    return { status: res.status, body };
  }

  return {
    async login(email: string, password: string): Promise<AdminAuthSession> {
      const { status, body } = await postAuth('/admin/auth/login', {
        body: {
          email: email.trim().toLowerCase(),
          password,
        },
      });
      return parseAuthSession(body, status);
    },

    async refresh(signal?: AbortSignal): Promise<AdminAuthSession> {
      const { status, body } = await postAuth('/admin/auth/refresh', {
        signal,
      });
      return parseAuthSession(body, status);
    },

    async logout(accessToken?: string | null): Promise<void> {
      await postAuth('/admin/auth/logout', {
        accessToken,
        allowEmptySuccess: true,
      });
    },
  };
}
