import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { CmsApiError } from '../api/apiErrors';
import { getCmsConfig, normalizeApiBaseUrl } from '../config/env';
import {
  createAdminAuthClient,
  type AdminAuthClient,
  type AdminAuthSession,
} from './adminAuthClient';
import {
  AuthContext,
  type AuthContextValue,
  type RefreshSessionOptions,
} from './authContextStore';

export interface AuthProviderProps {
  children: ReactNode;
  authClient?: AdminAuthClient;
  apiBaseUrl?: string;
}

interface InFlightRefreshEntry {
  promise: Promise<AdminAuthSession>;
  controller: AbortController;
}

const AUTH_REFRESH_LOCK_NAME = 'ekids-cms-auth-refresh';

const SESSION_TRANSIENT_WARNING =
  'Không thể làm mới phiên do máy chủ tạm bận hoặc mất kết nối. Nội dung đang soạn vẫn được giữ nguyên.';

const LOGOUT_FAILED_NOTICE =
  'Máy chủ chưa đăng xuất được. Phiên đăng nhập vẫn còn hiệu lực trên máy chủ nếu tải lại trang. Vui lòng thử lại.';

const inFlightRefreshByClient = new WeakMap<
  AdminAuthClient,
  InFlightRefreshEntry
>();

function getErrorStatus(error: unknown): number | null {
  if (error instanceof CmsApiError) {
    return error.status;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }
  return null;
}

function isSessionExpiredError(error: unknown): boolean {
  const status = getErrorStatus(error);
  return status === 401 || status === 403;
}

async function executeRefreshWithLock(
  client: AdminAuthClient,
  signal: AbortSignal,
): Promise<AdminAuthSession> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.locks &&
    typeof navigator.locks.request === 'function'
  ) {
    const result = await navigator.locks.request(AUTH_REFRESH_LOCK_NAME, () =>
      client.refresh(signal),
    );
    return result as AdminAuthSession;
  }

  return client.refresh(signal);
}

function getOrStartRefresh(client: AdminAuthClient): InFlightRefreshEntry {
  const existing = inFlightRefreshByClient.get(client);
  if (existing) {
    return existing;
  }

  const controller = new AbortController();
  const promise = executeRefreshWithLock(client, controller.signal).finally(
    () => {
      if (inFlightRefreshByClient.get(client)?.promise === promise) {
        inFlightRefreshByClient.delete(client);
      }
    },
  );

  const entry: InFlightRefreshEntry = { promise, controller };
  inFlightRefreshByClient.set(client, entry);
  return entry;
}

/**
 * Provider quản lý phiên đăng nhập admin hoàn toàn trong bộ nhớ (không dùng Web Storage).
 */
export function AuthProvider({
  children,
  authClient: authClientProp,
  apiBaseUrl: apiBaseUrlProp,
}: AuthProviderProps) {
  const resolvedApiBaseUrl = useMemo(() => {
    if (apiBaseUrlProp !== undefined) {
      return normalizeApiBaseUrl(apiBaseUrlProp);
    }
    return getCmsConfig().apiBaseUrl;
  }, [apiBaseUrlProp]);

  const client = useMemo(
    () =>
      authClientProp ??
      createAdminAuthClient({ baseUrl: resolvedApiBaseUrl }),
    [authClientProp, resolvedApiBaseUrl],
  );

  const [session, setSession] = useState<AdminAuthSession | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [reauthRequired, setReauthRequired] = useState(false);
  const [sessionWarning, setSessionWarning] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const accessTokenRef = useRef<string | null>(null);
  const hadSessionRef = useRef(false);
  const authEpochRef = useRef(0);

  const getAccessToken = useCallback((): string | null => {
    return accessTokenRef.current;
  }, []);

  const clearSessionWarning = useCallback(() => {
    setSessionWarning(null);
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const refreshSession = useCallback(
    async (options?: RefreshSessionOptions): Promise<string | null> => {
      const startEpoch = authEpochRef.current;
      const entry = getOrStartRefresh(client);

      try {
        const nextSession = await entry.promise;

        if (
          authEpochRef.current !== startEpoch ||
          entry.controller.signal.aborted
        ) {
          return null;
        }

        accessTokenRef.current = nextSession.accessToken;
        hadSessionRef.current = true;
        setSession(nextSession);
        setReauthRequired(false);
        setSessionWarning(null);
        return nextSession.accessToken;
      } catch (error) {
        if (
          authEpochRef.current !== startEpoch ||
          entry.controller.signal.aborted
        ) {
          return null;
        }

        if (isSessionExpiredError(error)) {
          accessTokenRef.current = null;
          setSession(null);
          setSessionWarning(null);
          if (hadSessionRef.current) {
            setReauthRequired(true);
          }
          return null;
        }

        if (!options?.silent || hadSessionRef.current) {
          setSessionWarning(SESSION_TRANSIENT_WARNING);
        }
        return null;
      }
    },
    [client],
  );

  useEffect(() => {
    let cancelled = false;

    void Promise.resolve().then(() => {
      if (cancelled) {
        return;
      }
      return refreshSession({ silent: true }).finally(() => {
        if (!cancelled) {
          setIsBootstrapping(false);
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [refreshSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<AdminAuthSession> => {
      const loginEpoch = authEpochRef.current + 1;
      authEpochRef.current = loginEpoch;

      const inFlight = inFlightRefreshByClient.get(client);
      if (inFlight) {
        inFlight.controller.abort();
        inFlightRefreshByClient.delete(client);
      }

      const nextSession = await client.login(email, password);
      if (authEpochRef.current !== loginEpoch) {
        return nextSession;
      }

      accessTokenRef.current = nextSession.accessToken;
      hadSessionRef.current = true;
      setSession(nextSession);
      setReauthRequired(false);
      setSessionWarning(null);
      setAuthNotice(null);
      return nextSession;
    },
    [client],
  );

  const clearLocalSession = useCallback(() => {
    accessTokenRef.current = null;
    hadSessionRef.current = false;
    setSession(null);
    setReauthRequired(false);
    setSessionWarning(null);
    setAuthNotice(null);
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    const currentToken = accessTokenRef.current;
    const logoutEpoch = authEpochRef.current + 1;
    authEpochRef.current = logoutEpoch;

    const inFlight = inFlightRefreshByClient.get(client);
    if (inFlight) {
      inFlight.controller.abort();
      inFlightRefreshByClient.delete(client);
    }

    setAuthNotice(null);

    try {
      await client.logout(currentToken);
    } catch (error) {
      if (authEpochRef.current !== logoutEpoch) {
        return;
      }

      if (getErrorStatus(error) !== 401) {
        setAuthNotice(LOGOUT_FAILED_NOTICE);
        return;
      }

      // 401 có thể chỉ do access token đã hết hạn trong khi cookie refresh vẫn còn hiệu lực.
      // Làm mới phiên một lần rồi gửi lại lệnh logout bằng token mới; dùng cùng logoutEpoch để không tự hủy.
      let refreshedSession: AdminAuthSession;
      try {
        const refreshEntry = getOrStartRefresh(client);
        refreshedSession = await refreshEntry.promise;
      } catch (refreshError) {
        if (authEpochRef.current !== logoutEpoch) {
          return;
        }
        if (isSessionExpiredError(refreshError)) {
          clearLocalSession();
          return;
        }
        setAuthNotice(LOGOUT_FAILED_NOTICE);
        return;
      }

      if (authEpochRef.current !== logoutEpoch) {
        return;
      }

      accessTokenRef.current = refreshedSession.accessToken;
      setSession(refreshedSession);

      try {
        await client.logout(refreshedSession.accessToken);
      } catch {
        if (authEpochRef.current !== logoutEpoch) {
          return;
        }
        setAuthNotice(LOGOUT_FAILED_NOTICE);
        return;
      }
    }

    if (authEpochRef.current !== logoutEpoch) {
      return;
    }

    clearLocalSession();
  }, [clearLocalSession, client]);

  const hasPermission = useCallback(
    (permission: string): boolean => {
      if (!session) {
        return false;
      }
      return (
        session.admin.permissions.includes(permission) ||
        session.admin.permissions.includes('*')
      );
    },
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      admin: session?.admin ?? null,
      accessToken: session?.accessToken ?? null,
      getAccessToken,
      apiBaseUrl: resolvedApiBaseUrl,
      isBootstrapping,
      reauthRequired,
      sessionWarning,
      clearSessionWarning,
      authNotice,
      clearAuthNotice,
      hasPermission,
      login,
      refreshSession,
      logout,
    }),
    [
      session,
      getAccessToken,
      resolvedApiBaseUrl,
      isBootstrapping,
      reauthRequired,
      sessionWarning,
      clearSessionWarning,
      authNotice,
      clearAuthNotice,
      hasPermission,
      login,
      refreshSession,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
