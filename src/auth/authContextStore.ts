import { createContext } from 'react';
import type { AdminAuthSession, AdminUser } from './adminAuthClient';

export interface RefreshSessionOptions {
  silent?: boolean;
}

export interface AuthContextValue {
  session: AdminAuthSession | null;
  admin: AdminUser | null;
  accessToken: string | null;
  getAccessToken: () => string | null;
  apiBaseUrl: string;
  isBootstrapping: boolean;
  reauthRequired: boolean;
  sessionWarning: string | null;
  clearSessionWarning: () => void;
  authNotice: string | null;
  clearAuthNotice: () => void;
  hasPermission: (permission: string) => boolean;
  login: (email: string, password: string) => Promise<AdminAuthSession>;
  refreshSession: (options?: RefreshSessionOptions) => Promise<string | null>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
