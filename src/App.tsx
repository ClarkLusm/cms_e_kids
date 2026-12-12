import type { CmsApiClient } from './api/cmsApiClient';
import { CmsShell } from './app/CmsShell';
import type { CmsResourceDefinition } from './app/cmsResources';
import { AdminLoginScreen } from './auth/AdminLoginScreen';
import { AuthProvider } from './auth/AuthContext';
import type { AdminAuthClient } from './auth/adminAuthClient';
import { useAuth } from './auth/useAuth';

export interface AppProps {
  authClient?: AdminAuthClient;
  apiClient?: CmsApiClient;
  apiBaseUrl?: string;
  resources?: readonly CmsResourceDefinition[];
}

interface AppGateProps {
  apiClient?: CmsApiClient;
  resources?: readonly CmsResourceDefinition[];
}

function AppGate({ apiClient, resources }: AppGateProps) {
  const { session, isBootstrapping, reauthRequired } = useAuth();

  if (isBootstrapping) {
    return (
      <main className="cms-boot-screen">
        <p>Đang kiểm tra phiên đăng nhập...</p>
      </main>
    );
  }

  if (!session && !reauthRequired) {
    return <AdminLoginScreen />;
  }

  return (
    <>
      <CmsShell apiClient={apiClient} resources={resources} />
      {reauthRequired ? (
        <div
          className="cms-reauth-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Đăng nhập lại để tiếp tục"
        >
          <div className="cms-reauth-panel">
            <div className="cms-alert-warning" role="alert">
              Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục mà không mất
              dữ liệu đang soạn.
            </div>
            <AdminLoginScreen />
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * Root component của E-Kids CMS.
 */
export function App({ authClient, apiClient, apiBaseUrl, resources }: AppProps) {
  return (
    <AuthProvider authClient={authClient} apiBaseUrl={apiBaseUrl}>
      <AppGate apiClient={apiClient} resources={resources} />
    </AuthProvider>
  );
}

export default App;
