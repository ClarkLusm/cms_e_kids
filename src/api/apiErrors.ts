export type CmsApiErrorKind =
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'locked'
  | 'rate_limit'
  | 'server'
  | 'network';

export interface ValidationReport {
  valid: boolean;
  issues: string[];
}

export interface CmsApiErrorInit {
  status: number;
  kind: CmsApiErrorKind;
  title: string;
  messages?: string[];
  code?: string;
}

const NETWORK_FRIENDLY_MESSAGE =
  'Vui lòng kiểm tra kết nối mạng và thử lại.';

const RAW_HTTP_REASON_PHRASES = new Set([
  'bad request',
  'unauthorized',
  'forbidden',
  'not found',
  'method not allowed',
  'conflict',
  'payload too large',
  'unprocessable entity',
  'locked',
  'too many requests',
  'internal server error',
  'not implemented',
  'bad gateway',
  'service unavailable',
  'gateway timeout',
]);

const NETWORK_ERROR_PATTERN =
  /failed to fetch|networkerror|network request failed|load failed|network down|fetch failed|econnrefused|err_network/i;

const RAW_HTML_PATTERN = /^\s*<(?:!doctype|html|head|body)\b/i;

/**
 * Lỗi chuẩn hóa từ phản hồi HTTP hoặc lỗi kết nối mạng của API CMS.
 */
export class CmsApiError extends Error {
  readonly status: number;
  readonly kind: CmsApiErrorKind;
  readonly title: string;
  readonly messages: string[];
  readonly code?: string;

  constructor(init: CmsApiErrorInit) {
    const normalizedMessages = (init.messages ?? [])
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    const fullMessage =
      normalizedMessages.length > 0
        ? `${init.title}: ${normalizedMessages.join('; ')}`
        : init.title;

    super(fullMessage);
    this.name = 'CmsApiError';
    this.status = init.status;
    this.kind = init.kind;
    this.title = init.title;
    this.messages = normalizedMessages;
    this.code = init.code;
  }
}

/**
 * Lỗi bảo vệ chặn CMS gọi các endpoint `/tables` bị cấm.
 */
export class ForbiddenEndpointError extends Error {
  constructor(message = 'CMS không được phép gọi /tables') {
    super(message);
    this.name = 'ForbiddenEndpointError';
  }
}

/**
 * Lỗi khi thực hiện thao tác quản trị hoặc ghi dữ liệu mà chưa có access token hợp lệ.
 */
export class AuthRequiredError extends Error {
  constructor(
    message = 'Vui lòng đăng nhập admin trước khi thực hiện thao tác này.',
  ) {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

/**
 * Lỗi bảo vệ chặn gọi `DELETE` (ẩn mềm) lên các tài nguyên chưa hỗ trợ soft-delete ở máy chủ.
 */
export class SoftDeleteUnsupportedError extends Error {
  constructor(message = 'Tài nguyên này chưa hỗ trợ ẩn mềm ở máy chủ.') {
    super(message);
    this.name = 'SoftDeleteUnsupportedError';
  }
}

function sanitizeMessageItem(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (RAW_HTML_PATTERN.test(trimmed)) {
    return null;
  }
  if (NETWORK_ERROR_PATTERN.test(trimmed)) {
    return NETWORK_FRIENDLY_MESSAGE;
  }
  if (RAW_HTTP_REASON_PHRASES.has(trimmed.toLowerCase())) {
    return null;
  }
  return trimmed;
}

function pushSanitized(target: string[], raw: unknown): void {
  if (typeof raw !== 'string' && (raw === null || raw === undefined)) {
    return;
  }
  const text = typeof raw === 'string' ? raw : String(raw);
  const sanitized = sanitizeMessageItem(text);
  if (sanitized && !target.includes(sanitized)) {
    target.push(sanitized);
  }
}

function extractBodyDetails(
  body: unknown,
  normalizedStatus: number,
): {
  messages: string[];
  code?: string;
} {
  if (body instanceof Error) {
    if (
      normalizedStatus === 0 ||
      NETWORK_ERROR_PATTERN.test(body.message) ||
      body instanceof TypeError
    ) {
      return { messages: [NETWORK_FRIENDLY_MESSAGE] };
    }
    const sanitized = sanitizeMessageItem(body.message);
    return { messages: sanitized ? [sanitized] : [] };
  }

  if (normalizedStatus === 0) {
    if (typeof body === 'string') {
      const sanitized = sanitizeMessageItem(body);
      return {
        messages: sanitized ? [sanitized] : [NETWORK_FRIENDLY_MESSAGE],
      };
    }
    if (typeof body !== 'object' || body === null) {
      return { messages: [NETWORK_FRIENDLY_MESSAGE] };
    }
  }

  if (typeof body === 'string') {
    const sanitized = sanitizeMessageItem(body);
    return { messages: sanitized ? [sanitized] : [] };
  }

  if (typeof body !== 'object' || body === null) {
    return { messages: [] };
  }

  const record = body as Record<string, unknown>;
  const messages: string[] = [];

  if (Array.isArray(record.message)) {
    for (const item of record.message) {
      pushSanitized(messages, item);
    }
  } else if (typeof record.message === 'string') {
    pushSanitized(messages, record.message);
  }

  if (Array.isArray(record.issues)) {
    for (const item of record.issues) {
      pushSanitized(messages, item);
    }
  }

  if (messages.length === 0 && typeof record.error === 'string') {
    pushSanitized(messages, record.error);
  }

  if (normalizedStatus === 0 && messages.length === 0) {
    messages.push(NETWORK_FRIENDLY_MESSAGE);
  }

  const code =
    typeof record.code === 'string' && record.code.trim().length > 0
      ? record.code.trim()
      : undefined;

  return { messages, code };
}

function mapStatusMeta(status: number): {
  kind: CmsApiErrorKind;
  title: string;
} {
  if (status === 0 || !Number.isFinite(status) || status < 100) {
    return {
      kind: 'network',
      title: 'Không thể kết nối tới máy chủ',
    };
  }

  switch (status) {
    case 400:
      return {
        kind: 'validation',
        title: 'Dữ liệu không hợp lệ',
      };
    case 401:
      return {
        kind: 'unauthorized',
        title: 'Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập',
      };
    case 403:
      return {
        kind: 'forbidden',
        title: 'Bạn không có quyền thực hiện thao tác này',
      };
    case 404:
      return {
        kind: 'not_found',
        title: 'Không tìm thấy dữ liệu yêu cầu',
      };
    case 409:
      return {
        kind: 'conflict',
        title: 'Dữ liệu đang được sử dụng hoặc bị trùng',
      };
    case 423:
      return {
        kind: 'locked',
        title: 'Tài khoản tạm thời bị khóa',
      };
    case 429:
      return {
        kind: 'rate_limit',
        title: 'Bạn thao tác quá nhanh, vui lòng thử lại sau',
      };
    default:
      if (status >= 500) {
        return {
          kind: 'server',
          title: 'Máy chủ đang gặp sự cố, vui lòng thử lại sau',
        };
      }
      return {
        kind: status === 422 ? 'validation' : 'server',
        title:
          status === 422
            ? 'Dữ liệu không hợp lệ'
            : 'Không thể xử lý yêu cầu, vui lòng thử lại',
      };
  }
}

/**
 * Chuyển đổi mã HTTP và payload lỗi kiểu NestJS thành `CmsApiError` có thông báo tiếng Việt thân thiện.
 */
export function parseApiError(status: number, body: unknown): CmsApiError {
  const normalizedStatus =
    status === 0 || !Number.isFinite(status) || status < 100 ? 0 : status;
  const { kind, title } = mapStatusMeta(normalizedStatus);
  const { messages, code } = extractBodyDetails(body, normalizedStatus);

  return new CmsApiError({
    status: normalizedStatus,
    kind,
    title,
    messages,
    code,
  });
}
