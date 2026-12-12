import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function validateProductionApiBaseUrl(rawValue: string | undefined): void {
  const trimmed = rawValue?.trim() ?? '';
  if (!trimmed) {
    throw new Error(
      'Thiếu biến môi trường VITE_API_BASE_URL cho bản production. Hãy cấu hình VITE_API_BASE_URL trước khi build.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Địa chỉ API (VITE_API_BASE_URL) không hợp lệ.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Địa chỉ API (VITE_API_BASE_URL) phải dùng giao thức HTTP hoặc HTTPS.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!LOCAL_HOSTNAMES.has(host) && parsed.protocol !== 'https:') {
    throw new Error('Địa chỉ API ngoài máy cục bộ bắt buộc dùng giao thức HTTPS.');
  }
}

function validateCmsProductionEnvPlugin(): Plugin {
  return {
    name: 'ekids-validate-cms-production-env',
    configResolved(config) {
      if (config.command !== 'build' || config.mode !== 'production') {
        return;
      }
      const env = loadEnv(config.mode, config.envDir || process.cwd(), 'VITE_');
      const apiBaseUrl = env.VITE_API_BASE_URL ?? process.env.VITE_API_BASE_URL;
      validateProductionApiBaseUrl(apiBaseUrl);
    },
  };
}

export default defineConfig({
  plugins: [react(), validateCmsProductionEnvPlugin()],
  server: {
    host: 'localhost',
  },
});
