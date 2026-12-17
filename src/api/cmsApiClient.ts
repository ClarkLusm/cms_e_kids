import { normalizeApiBaseUrl } from '../config/env';
import {
  QUIZ_DRAFT_ENDPOINT, isImportPreview, isQuizDraft, isSafeCount, type QuizDraftApi,
} from './quizDraftApi';
import {
  AuthRequiredError,
  CmsApiError,
  ForbiddenEndpointError,
  SoftDeleteUnsupportedError,
  parseApiError,
  type ValidationReport,
} from './apiErrors';

export type CmsMediaRecord = Record<string, unknown> & { id: string; type: string; url: string };

export function isCmsMediaRecord(value: unknown): value is CmsMediaRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return [row.id, row.type, row.url].every((field) => typeof field === 'string' && field.trim() !== '');
}

export interface CmsApiClient {
  list<T extends Record<string, unknown>>(
    endpoint: string,
    query?: Record<string, string | number | boolean | undefined>,
  ): Promise<T[]>;
  get<T extends Record<string, unknown>>(endpoint: string, id: string): Promise<T>;
  create<T extends Record<string, unknown>>(
    endpoint: string,
    payload: Record<string, unknown>,
  ): Promise<T>;
  update<T extends Record<string, unknown>>(
    endpoint: string,
    id: string,
    payload: Record<string, unknown>,
  ): Promise<T>;
  softDelete(
    endpoint: string,
    id: string,
  ): Promise<{ deleted: boolean; deletedAt?: number }>;
  quizDrafts?: QuizDraftApi;
  uploadMedia?(file: File, altText?: string): Promise<CmsMediaRecord>;
  validate(
    endpoint: string,
    payload: Record<string, unknown>,
  ): Promise<ValidationReport>;
}

export interface CreateCmsApiClientOptions {
  baseUrl: string;
  getAccessToken: () => string | null;
  onUnauthorized?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

/**
 * Danh sách endpoint thực sự hỗ trợ ẩn mềm (soft-delete) ở máy chủ API.
 */
export const SOFT_DELETE_SUPPORTED_ENDPOINTS: ReadonlySet<string> = new Set([
  '/characters',
  '/story-episodes',
  '/bosses',
  '/classes',
  '/media',
]);

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolvePathSegments(rawPath: string): string {
  const segments = rawPath.split('/');
  const stack: string[] = [];

  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  return `/${stack.join('/')}`;
}

function splitEndpoint(endpoint: string): { rawPath: string; suffix: string } {
  const trimmed = endpoint.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    return {
      rawPath: parsed.pathname,
      suffix: `${parsed.search}${parsed.hash}`,
    };
  }

  const queryIndex = trimmed.indexOf('?');
  const hashIndex = trimmed.indexOf('#');
  let splitIndex = -1;

  if (queryIndex !== -1 && hashIndex !== -1) {
    splitIndex = Math.min(queryIndex, hashIndex);
  } else if (queryIndex !== -1) {
    splitIndex = queryIndex;
  } else if (hashIndex !== -1) {
    splitIndex = hashIndex;
  }

  if (splitIndex === -1) {
    return { rawPath: trimmed, suffix: '' };
  }

  return {
    rawPath: trimmed.slice(0, splitIndex),
    suffix: trimmed.slice(splitIndex),
  };
}

function isForbiddenTablesPath(normalizedPath: string): boolean {
  const lower = normalizedPath.toLowerCase();
  return (
    lower === '/tables' ||
    lower.startsWith('/tables/') ||
    lower === '/api/tables' ||
    lower.startsWith('/api/tables/')
  );
}

/**
 * Chuẩn hóa đường dẫn endpoint bắt đầu bằng `/` và chặn mọi truy cập tới `/tables` hoặc `/api/tables`.
 */
export function assertAllowedEndpoint(endpoint: string): string {
  const { rawPath, suffix } = splitEndpoint(endpoint);
  const decodedNormalized = resolvePathSegments(safeDecode(rawPath));

  if (isForbiddenTablesPath(decodedNormalized)) {
    throw new ForbiddenEndpointError('CMS không được phép gọi /tables');
  }

  const normalizedPath = resolvePathSegments(rawPath);
  if (isForbiddenTablesPath(normalizedPath)) {
    throw new ForbiddenEndpointError('CMS không được phép gọi /tables');
  }

  return `${normalizedPath}${suffix}`;
}

/**
 * Kiểm tra endpoint có nằm trong danh sách hỗ trợ ẩn mềm ở máy chủ hay không.
 */
export function supportsSoftDeleteEndpoint(endpoint: string): boolean {
  const normalized = assertAllowedEndpoint(endpoint);
  const { rawPath } = splitEndpoint(normalized);
  const cleanPath = rawPath.replace(/\/+$/, '').toLowerCase() || '/';
  return SOFT_DELETE_SUPPORTED_ENDPOINTS.has(cleanPath);
}

function isAdminAuthEndpoint(normalizedEndpoint: string): boolean {
  const pathOnly = normalizedEndpoint.split(/[?#]/, 1)[0].toLowerCase();
  return (
    pathOnly === '/admin/auth' ||
    pathOnly.startsWith('/admin/auth/') ||
    pathOnly === '/api/admin/auth' ||
    pathOnly.startsWith('/api/admin/auth/')
  );
}

function buildResourceUrl(
  baseUrl: string,
  normalizedEndpoint: string,
  extraSegment?: string,
  query?: Record<string, string | number | boolean | undefined>,
): string {
  const { rawPath, suffix } = splitEndpoint(normalizedEndpoint);
  const basePath = rawPath === '/' ? '' : rawPath.replace(/\/+$/, '');
  const fullPath = extraSegment
    ? `${basePath}/${encodeURIComponent(extraSegment)}`
    : rawPath;

  const url = `${baseUrl}${fullPath}${suffix}`;
  if (!query) {
    return url;
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }

  const serialized = params.toString();
  if (!serialized) {
    return url;
  }

  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${serialized}`;
}

function requiresAuthorization(method: string, normalizedEndpoint: string): boolean {
  const pathOnly = normalizedEndpoint.split(/[?#]/, 1)[0].toLowerCase();
  const isAdminPath =
    pathOnly === '/admin' ||
    pathOnly.startsWith('/admin/') ||
    pathOnly === '/api/admin' ||
    pathOnly.startsWith('/api/admin/');

  const upperMethod = method.toUpperCase();
  const isWriteMethod = upperMethod !== 'GET' && upperMethod !== 'HEAD';

  return isAdminPath || isWriteMethod;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createInvalidResponseError(status: number): CmsApiError {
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

async function readStrictJsonBody(res: Response): Promise<unknown> {
  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('text/html')) {
    throw createInvalidResponseError(res.status);
  }

  const text = await res.text();
  if (!text.trim()) {
    throw createInvalidResponseError(res.status);
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw createInvalidResponseError(res.status);
  }
}

/**
 * Tạo HTTP client chuẩn hóa cho CMS E-Kids với bảo vệ `/tables`, bảo vệ soft-delete,
 * tách biệt `credentials`, gửi `Bearer` cho mọi request khi có token và tự động refresh 1 lần khi 401.
 */
export function createCmsApiClient(
  options: CreateCmsApiClientOptions,
): CmsApiClient {
  const baseUrl = normalizeApiBaseUrl(options.baseUrl);
  const fetchFn: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  async function requestJson(
    method: string,
    normalizedEndpoint: string,
    url: string,
    payload?: Record<string, unknown> | FormData,
    retryAfterRefresh = true,
  ): Promise<{ status: number; data: unknown }> {
    const multipart = typeof FormData !== 'undefined' && payload instanceof FormData;
    const needsAuth = requiresAuthorization(method, normalizedEndpoint);
    const rawToken = options.getAccessToken();
    const token = rawToken ? rawToken.trim() : '';

    if (needsAuth && !token) {
      throw new AuthRequiredError(
        'Vui lòng đăng nhập admin trước khi thực hiện thao tác này.',
      );
    }

    const buildHeaders = (authToken: string | null): Record<string, string> => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (payload !== undefined && !multipart) {
        headers['Content-Type'] = 'application/json';
      }
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      return headers;
    };

    const credentials: RequestCredentials = isAdminAuthEndpoint(normalizedEndpoint)
      ? 'include'
      : 'omit';

    const executeFetch = async (authToken: string | null): Promise<Response> => {
      try {
        return await fetchFn(url, {
          method,
          credentials,
          headers: buildHeaders(authToken),
          body: multipart ? payload : payload !== undefined ? JSON.stringify(payload) : undefined,
        });
      } catch (error) {
        throw parseApiError(0, error);
      }
    };

    let res = await executeFetch(token || null);

    if (res.status === 401 && options.onUnauthorized) {
      const nextToken = await options.onUnauthorized();
      const trimmedNext = nextToken ? nextToken.trim() : '';

      if (trimmedNext && retryAfterRefresh) {
        res = await executeFetch(trimmedNext);
      }
    }

    if (!res.ok) {
      const errorBody = await readErrorBody(res);
      throw parseApiError(res.status, errorBody);
    }

    const data = await readStrictJsonBody(res);
    return { status: res.status, data };
  }

  async function quizRequest(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: Record<string, unknown>,
    query?: Record<string, string | number>,
  ) {
    const endpoint = assertAllowedEndpoint(QUIZ_DRAFT_ENDPOINT + path);
    return requestJson(method, endpoint, buildResourceUrl(baseUrl, endpoint, undefined, query), body,
      method === 'GET' || path === '/import/preview');
  }
  const draftPath = (id: string) => {
    // A draft ID is a single path segment. Dot segments (including encoded ones)
    // cannot be allowed to change routing inside fetch.
    if (!id || id === '.' || id === '..' || /[\\/%?#]/u.test(id)) {
      throw createInvalidResponseError(0);
    }
    return `/${encodeURIComponent(id)}`;
  };
  const quizDrafts: QuizDraftApi = {
    async list(page, limit, filter) {
      const { data, status } = await quizRequest('GET', '', undefined, {
        page, limit, ...(filter ? { status: filter } : {}),
      });
      if (!isPlainObject(data) || !Array.isArray(data.data) || !data.data.every(isQuizDraft) ||
          data.data.length > limit || !isSafeCount(data.total) || data.total < data.data.length) {
        throw createInvalidResponseError(status);
      }
      return { data: data.data, total: data.total };
    },
    async get(id) {
      const { data, status } = await quizRequest('GET', draftPath(id));
      if (!isQuizDraft(data) || data.id !== id) throw createInvalidResponseError(status);
      return data;
    },
    async preview(source) {
      const { data, status } = await quizRequest('POST', '/import/preview', { package: source });
      if (!isImportPreview(data)) throw createInvalidResponseError(status);
      return data;
    },
    async import(source, fingerprint, idempotencyKey) {
      const { data, status } = await quizRequest('POST', '/import', { package: source, fingerprint, idempotencyKey });
      if (!isPlainObject(data) || typeof data.batchId !== 'string' || !data.batchId ||
          !isSafeCount(data.createdCount)) {
        throw createInvalidResponseError(status);
      }
      return { batchId: data.batchId, createdCount: data.createdCount };
    },
    async edit(id, changes) {
      const { data, status } = await quizRequest('PATCH', draftPath(id), { ...changes });
      if (!isQuizDraft(data) || data.id !== id || data.revision <= changes.expectedRevision ||
          data.status !== 'draft') {
        throw createInvalidResponseError(status);
      }
      return data;
    },
    async transition(id, action, revision, note) {
      const { data, status } = await quizRequest('POST', `${draftPath(id)}/${action}`,
        { expectedRevision: revision, ...(note ? { note } : {}) });
      const expected = { submit: 'in_review', return: 'draft', approve: 'approved', publish: 'published' };
      if (!isQuizDraft(data) || data.id !== id || data.revision <= revision ||
          data.status !== expected[action] || (action === 'publish' && !data.publishedQuizId)) {
        throw createInvalidResponseError(status);
      }
      return data;
    },
  };

  return {
    quizDrafts,
    async list<T extends Record<string, unknown>>(
      endpoint: string,
      query?: Record<string, string | number | boolean | undefined>,
    ): Promise<T[]> {
      const normalized = assertAllowedEndpoint(endpoint);
      const url = buildResourceUrl(baseUrl, normalized, undefined, query);
      const { status, data } = await requestJson('GET', normalized, url);

      if (Array.isArray(data)) {
        return data as T[];
      }
      if (isPlainObject(data)) {
        if (Array.isArray(data.items)) {
          return data.items as T[];
        }
        if (Array.isArray(data.data)) {
          return data.data as T[];
        }
      }

      throw createInvalidResponseError(status);
    },

    async get<T extends Record<string, unknown>>(
      endpoint: string,
      id: string,
    ): Promise<T> {
      const normalized = assertAllowedEndpoint(endpoint);
      const url = buildResourceUrl(baseUrl, normalized, id);
      const { status, data } = await requestJson('GET', normalized, url);

      if (!isPlainObject(data)) {
        throw createInvalidResponseError(status);
      }

      return data as T;
    },

    async create<T extends Record<string, unknown>>(
      endpoint: string,
      payload: Record<string, unknown>,
    ): Promise<T> {
      const normalized = assertAllowedEndpoint(endpoint);
      const url = buildResourceUrl(baseUrl, normalized);
      const { status, data } = await requestJson(
        'POST',
        normalized,
        url,
        payload,
      );

      if (!isPlainObject(data)) {
        throw createInvalidResponseError(status);
      }

      return data as T;
    },

    async update<T extends Record<string, unknown>>(
      endpoint: string,
      id: string,
      payload: Record<string, unknown>,
    ): Promise<T> {
      const normalized = assertAllowedEndpoint(endpoint);
      const url = buildResourceUrl(baseUrl, normalized, id);
      const { status, data } = await requestJson(
        'PATCH',
        normalized,
        url,
        payload,
      );

      if (!isPlainObject(data)) {
        throw createInvalidResponseError(status);
      }

      return data as T;
    },

    async softDelete(
      endpoint: string,
      id: string,
    ): Promise<{ deleted: boolean; deletedAt?: number }> {
      const normalized = assertAllowedEndpoint(endpoint);
      if (!supportsSoftDeleteEndpoint(normalized)) {
        throw new SoftDeleteUnsupportedError();
      }

      const url = buildResourceUrl(baseUrl, normalized, id);
      const { status, data } = await requestJson('DELETE', normalized, url);

      if (status === 204) {
        return { deleted: true };
      }

      if (!isPlainObject(data)) {
        throw createInvalidResponseError(status);
      }

      const deleted =
        typeof data.deleted === 'boolean' ? data.deleted : true;
      const deletedAt =
        typeof data.deletedAt === 'number' ? data.deletedAt : undefined;
      return deletedAt !== undefined ? { deleted, deletedAt } : { deleted };
    },

    async uploadMedia(file: File, altText?: string): Promise<CmsMediaRecord> {
      const body = new FormData();
      body.append('file', file);
      const alt = altText?.trim();
      if (alt) body.append('altText', alt);
      const endpoint = '/media/upload';
      const { status, data } = await requestJson(
        'POST', endpoint, buildResourceUrl(baseUrl, endpoint), body, false,
      );
      const expectedType = file.type.split('/', 1)[0];
      if (!isCmsMediaRecord(data) || data.type !== expectedType) {
        throw createInvalidResponseError(status);
      }
      return data;
    },

    async validate(
      endpoint: string,
      payload: Record<string, unknown>,
    ): Promise<ValidationReport> {
      const normalized = assertAllowedEndpoint(endpoint);
      const { rawPath } = splitEndpoint(normalized);
      const cleanPath = rawPath.replace(/\/+$/, '');
      const validateEndpoint = cleanPath.endsWith('/validate')
        ? normalized
        : assertAllowedEndpoint(`${cleanPath}/validate`);
      const url = buildResourceUrl(baseUrl, validateEndpoint);
      const { status, data } = await requestJson(
        'POST',
        validateEndpoint,
        url,
        payload,
      );

      if (!isPlainObject(data) || typeof data.valid !== 'boolean') {
        throw createInvalidResponseError(status);
      }

      return {
        valid: data.valid,
        issues: Array.isArray(data.issues)
          ? data.issues.map((item) => String(item))
          : [],
      };
    },
  };
}
