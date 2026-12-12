import { describe, expect, it } from 'vitest';
import {
  DEFAULT_API_BASE_URL,
  getCmsConfig,
  isLocalHostname,
  normalizeApiBaseUrl,
} from '../env';

describe('env config', () => {
  it('mặc định dùng http://localhost:3000/api khi không phải production và giá trị rỗng', () => {
    expect(DEFAULT_API_BASE_URL).toBe('http://localhost:3000/api');
    expect(normalizeApiBaseUrl(undefined)).toBe(DEFAULT_API_BASE_URL);
    expect(normalizeApiBaseUrl('')).toBe(DEFAULT_API_BASE_URL);
    expect(normalizeApiBaseUrl('   ')).toBe(DEFAULT_API_BASE_URL);
  });

  it('nhận diện đúng hostname cục bộ và hostname bên ngoài', () => {
    expect(isLocalHostname('localhost')).toBe(true);
    expect(isLocalHostname('LOCALHOST')).toBe(true);
    expect(isLocalHostname('127.0.0.1')).toBe(true);
    expect(isLocalHostname('::1')).toBe(true);
    expect(isLocalHostname('[::1]')).toBe(true);
    expect(isLocalHostname('api.ekids.vn')).toBe(false);
    expect(isLocalHostname('192.168.1.10')).toBe(false);
  });

  it('trim khoảng trắng, loại bỏ dấu / dư và chấp nhận URL cục bộ hoặc HTTPS bên ngoài', () => {
    expect(normalizeApiBaseUrl('  http://localhost:3000/api/  ')).toBe(
      'http://localhost:3000/api',
    );
    expect(normalizeApiBaseUrl('http://127.0.0.1:4000/api///')).toBe(
      'http://127.0.0.1:4000/api',
    );
    expect(normalizeApiBaseUrl('http://[::1]:3000/api/')).toBe(
      'http://[::1]:3000/api',
    );
    expect(normalizeApiBaseUrl('https://cms.ekids.vn/api///')).toBe(
      'https://cms.ekids.vn/api',
    );
  });

  it('ném lỗi khi thiếu VITE_API_BASE_URL ở bản production', () => {
    expect(() =>
      normalizeApiBaseUrl(undefined, { isProduction: true }),
    ).toThrowError('Thiếu biến môi trường VITE_API_BASE_URL cho bản production.');

    expect(() => normalizeApiBaseUrl('   ', { isProduction: true })).toThrowError(
      'Thiếu biến môi trường VITE_API_BASE_URL cho bản production.',
    );

    expect(() => getCmsConfig({ PROD: true })).toThrowError(
      'Thiếu biến môi trường VITE_API_BASE_URL cho bản production.',
    );

    expect(() => getCmsConfig({ MODE: 'production' })).toThrowError(
      'Thiếu biến môi trường VITE_API_BASE_URL cho bản production.',
    );
  });

  it('ném lỗi khi URL không hợp lệ hoặc host bên ngoài dùng HTTP không mã hóa', () => {
    expect(() => normalizeApiBaseUrl('///')).toThrowError(
      'Địa chỉ API (VITE_API_BASE_URL) không hợp lệ.',
    );
    expect(() => normalizeApiBaseUrl('not-a-valid-url')).toThrowError(
      'Địa chỉ API (VITE_API_BASE_URL) không hợp lệ.',
    );
    expect(() => normalizeApiBaseUrl('ftp://localhost:3000/api')).toThrowError(
      'Địa chỉ API (VITE_API_BASE_URL) không hợp lệ.',
    );
    expect(() => normalizeApiBaseUrl('http://api.ekids.vn/api')).toThrowError(
      'Địa chỉ API ngoài máy cục bộ bắt buộc dùng giao thức HTTPS.',
    );
  });

  it('getCmsConfig đọc VITE_API_BASE_URL và không trả về khóa bí mật', () => {
    const prodConfig = getCmsConfig({
      VITE_API_BASE_URL: 'https://api.ekids.vn/api/',
      PROD: true,
    });

    expect(prodConfig).toEqual({
      apiBaseUrl: 'https://api.ekids.vn/api',
    });
    expect(Object.keys(prodConfig)).toEqual(['apiBaseUrl']);

    const defaultConfig = getCmsConfig({});
    expect(defaultConfig).toEqual({
      apiBaseUrl: DEFAULT_API_BASE_URL,
    });
  });
});
