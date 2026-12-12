export const DEFAULT_API_BASE_URL = 'http://localhost:3000/api';

export interface CmsConfig {
  apiBaseUrl: string;
}

export interface NormalizeApiBaseUrlOptions {
  isProduction?: boolean;
}

export interface CmsEnvSource {
  VITE_API_BASE_URL?: string;
  PROD?: boolean;
  MODE?: string;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Kiểm tra hostname có phải máy cục bộ (localhost / loopback) hay không.
 */
export function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.trim().toLowerCase());
}

/**
 * Chuẩn hóa và kiểm tra hợp lệ URL gốc của API:
 * - Bắt buộc khai báo `VITE_API_BASE_URL` ở môi trường production.
 * - Chỉ chấp nhận giao thức `http:`/`https:`, và bắt buộc `https:` với host ngoài máy cục bộ.
 * - Loại bỏ dấu `/` dư ở cuối URL.
 */
export function normalizeApiBaseUrl(
  raw?: string,
  options?: NormalizeApiBaseUrlOptions,
): string {
  const trimmed = raw?.trim() ?? '';

  if (!trimmed) {
    if (options?.isProduction) {
      throw new Error(
        'Thiếu biến môi trường VITE_API_BASE_URL cho bản production.',
      );
    }
    return DEFAULT_API_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Địa chỉ API (VITE_API_BASE_URL) không hợp lệ.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Địa chỉ API (VITE_API_BASE_URL) không hợp lệ.');
  }

  if (!isLocalHostname(parsed.hostname) && parsed.protocol !== 'https:') {
    throw new Error(
      'Địa chỉ API ngoài máy cục bộ bắt buộc dùng giao thức HTTPS.',
    );
  }

  return trimmed.replace(/\/+$/, '');
}

/**
 * Đọc cấu hình công khai phía trình duyệt cho CMS từ biến môi trường `VITE_API_BASE_URL`.
 */
export function getCmsConfig(env?: CmsEnvSource): CmsConfig {
  const metaEnv =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as CmsEnvSource)
      : undefined;

  const rawUrl = env ? env.VITE_API_BASE_URL : metaEnv?.VITE_API_BASE_URL;
  const isProduction = env
    ? Boolean(env.PROD || env.MODE === 'production')
    : Boolean(metaEnv?.PROD || metaEnv?.MODE === 'production');

  return {
    apiBaseUrl: normalizeApiBaseUrl(rawUrl, { isProduction }),
  };
}
