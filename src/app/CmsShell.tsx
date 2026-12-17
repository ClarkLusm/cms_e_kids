import { useCallback, useMemo, useState } from 'react';
import { createCmsApiClient, type CmsApiClient } from '../api/cmsApiClient';
import { useAuth } from '../auth/useAuth';
import { CmsEntityCrudScreen } from '../crud/CmsEntityCrudScreen';
import { CMS_RESOURCES, type CmsResource } from './cmsResources';
import { MediaScreen } from './MediaScreen';
import { QuizDraftScreen } from './QuizDraftScreen';

export interface CmsShellProps {
  apiClient?: CmsApiClient;
  resources?: readonly CmsResource[];
}

/**
 * Khung giao diện quản trị sau khi admin đăng nhập, gắn trực tiếp `CmsEntityCrudScreen`
 * với `cmsApiClient`, phân quyền `hasPermission`, cảnh báo mất biểu mẫu khi chuyển tab,
 * thông báo thử lại khi đăng xuất lỗi và cơ chế tự làm mới phiên `refreshSession`.
 */
export function CmsShell({
  apiClient: apiClientProp,
  resources = CMS_RESOURCES,
}: CmsShellProps) {
  const {
    admin,
    apiBaseUrl,
    getAccessToken,
    hasPermission,
    reauthRequired,
    refreshSession,
    logout,
    sessionWarning,
    clearSessionWarning,
    authNotice,
    clearAuthNotice,
  } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [retainedAdmin, setRetainedAdmin] = useState(admin);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingResourceKey, setPendingResourceKey] = useState<string | null>(null);
  const [confirmLogoutWithUnsaved, setConfirmLogoutWithUnsaved] = useState(false);

  const handleDirtyChange = useCallback((dirty: boolean) => {
    setHasUnsavedChanges(dirty);
    if (!dirty) {
      setPendingResourceKey(null);
      setConfirmLogoutWithUnsaved(false);
    }
  }, []);

  if (admin && admin !== retainedAdmin) {
    setRetainedAdmin(admin);
  }

  const displayAdmin = admin ?? (reauthRequired ? retainedAdmin : null);

  const canUsePermission = (permission: string): boolean => {
    if (admin) {
      return hasPermission(permission);
    }
    if (reauthRequired && retainedAdmin) {
      return (
        retainedAdmin.permissions.includes(permission) ||
        retainedAdmin.permissions.includes('*')
      );
    }
    return false;
  };

  const visibleResources = useMemo(
    () =>
      resources.filter((item) => {
        if (admin) {
          return (
            hasPermission(item.readPermission) ||
            hasPermission(item.writePermission)
          );
        }
        if (reauthRequired && retainedAdmin) {
          return (
            retainedAdmin.permissions.includes(item.readPermission) ||
            retainedAdmin.permissions.includes(item.writePermission) ||
            retainedAdmin.permissions.includes('*')
          );
        }
        return false;
      }),
    [admin, hasPermission, reauthRequired, resources, retainedAdmin],
  );

  const [selectedKey, setSelectedKey] = useState<string>(
    () => visibleResources[0]?.key ?? '',
  );

  const activeResource = useMemo(() => {
    if (visibleResources.length === 0) {
      return null;
    }
    return (
      visibleResources.find((item) => item.key === selectedKey) ??
      visibleResources[0]
    );
  }, [selectedKey, visibleResources]);

  const resolvedApiClient = useMemo(
    () =>
      apiClientProp ??
      createCmsApiClient({
        baseUrl: apiBaseUrl,
        getAccessToken,
        onUnauthorized: refreshSession,
      }),
    [apiClientProp, apiBaseUrl, getAccessToken, refreshSession],
  );

  async function handleLogout() {
    setConfirmLogoutWithUnsaved(false);
    setPendingResourceKey(null);
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
    }
  }

  function handleLogoutClick() {
    if (hasUnsavedChanges) {
      setPendingResourceKey(null);
      setConfirmLogoutWithUnsaved(true);
      return;
    }
    void handleLogout();
  }

  function handleSelectResource(nextKey: string) {
    if (!activeResource || nextKey === activeResource.key) {
      return;
    }
    if (hasUnsavedChanges) {
      setConfirmLogoutWithUnsaved(false);
      setPendingResourceKey(nextKey);
      return;
    }
    setPendingResourceKey(null);
    setSelectedKey(nextKey);
  }

  function handleConfirmDiscardAndSwitch() {
    if (!pendingResourceKey) {
      return;
    }
    setHasUnsavedChanges(false);
    setConfirmLogoutWithUnsaved(false);
    setSelectedKey(pendingResourceKey);
    setPendingResourceKey(null);
  }

  const rolesText =
    displayAdmin && displayAdmin.roles.length > 0
      ? displayAdmin.roles.join(', ')
      : 'Chưa gán vai trò';
  const permissionsCount = displayAdmin ? displayAdmin.permissions.length : 0;

  return (
    <div className="cms-shell">
      <header className="cms-topbar">
        <div className="cms-topbar-brand">
          <h1>E-Kids CMS</h1>
          <div className="cms-topbar-meta">
            Máy chủ dữ liệu: <code>{apiBaseUrl}</code>
          </div>
        </div>

        <div className="cms-topbar-user">
          <div className="cms-user-badge">
            <span className="cms-user-email">
              {displayAdmin?.email ?? 'Quản trị viên'}
            </span>
            <span className="cms-user-roles">
              Vai trò: {rolesText} · {permissionsCount} quyền
            </span>
          </div>
          <button
            type="button"
            className="cms-btn-secondary"
            onClick={handleLogoutClick}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
          </button>
        </div>
      </header>

      <main className="cms-shell-main">
        {authNotice ? (
          <div className="cms-alert-error cms-alert-row" role="alert">
            <span>{authNotice}</span>
            <div className="cms-alert-actions">
              <button
                type="button"
                className="cms-btn-primary"
                onClick={handleLogoutClick}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? 'Đang thử lại...' : 'Thử đăng xuất lại'}
              </button>
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={clearAuthNotice}
                disabled={isLoggingOut}
              >
                Đóng
              </button>
            </div>
          </div>
        ) : null}

        {sessionWarning ? (
          <div className="cms-alert-warning" role="status" aria-live="polite">
            <span>{sessionWarning}</span>
            <button
              type="button"
              className="cms-btn-secondary"
              onClick={clearSessionWarning}
            >
              Đóng
            </button>
          </div>
        ) : null}

        {hasUnsavedChanges && confirmLogoutWithUnsaved ? (
          <div className="cms-alert-warning" role="alert">
            <span>
              Biểu mẫu hiện tại có thay đổi chưa lưu. Đăng xuất sẽ làm mất nội dung đang
              soạn.
            </span>
            <div className="cms-alert-actions">
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={() => setConfirmLogoutWithUnsaved(false)}
              >
                Ở lại biểu mẫu
              </button>
              <button
                type="button"
                className="cms-btn-primary"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={isLoggingOut}
              >
                Bỏ thay đổi và đăng xuất
              </button>
            </div>
          </div>
        ) : null}

        {hasUnsavedChanges && pendingResourceKey ? (
          <div className="cms-alert-warning" role="alert">
            <span>
              Biểu mẫu hiện tại có thay đổi chưa lưu. Chuyển mục sẽ làm mất nội dung đang
              soạn.
            </span>
            <div className="cms-alert-actions">
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={() => setPendingResourceKey(null)}
              >
                Ở lại biểu mẫu
              </button>
              <button
                type="button"
                className="cms-btn-primary"
                onClick={handleConfirmDiscardAndSwitch}
              >
                Bỏ thay đổi và chuyển mục
              </button>
            </div>
          </div>
        ) : null}

        {visibleResources.length === 0 || !activeResource ? (
          <section className="cms-card cms-status-card" aria-labelledby="cms-no-perm-title">
            <h2 id="cms-no-perm-title">Chưa có quyền truy cập phân hệ</h2>
            <p>
              Tài khoản của bạn hiện chưa được cấp quyền xem hoặc chỉnh sửa phân hệ quản trị
              nào. Vui lòng liên hệ quản trị hệ thống để được cấp quyền.
            </p>
          </section>
        ) : (
          <div className="cms-workspace">
            <nav className="cms-resource-nav" aria-label="Danh mục quản trị">
              {visibleResources.map((resource) => {
                const isActive = resource.key === activeResource.key;
                return (
                  <button
                    key={resource.key}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    className={
                      isActive ? 'cms-nav-btn cms-nav-btn-active' : 'cms-nav-btn'
                    }
                    onClick={() => handleSelectResource(resource.key)}
                  >
                    {resource.label}
                  </button>
                );
              })}
            </nav>

            <section className="cms-card cms-workspace-content">
              {activeResource.kind === 'quiz' ? (
                <QuizDraftScreen
                  key={JSON.stringify([displayAdmin?.id, activeResource.key])}
                  apiClient={resolvedApiClient}
                  canRead={canUsePermission(activeResource.readPermission)}
                  canWrite={canUsePermission(activeResource.writePermission)}
                  canReview={canUsePermission(activeResource.reviewPermission)}
                  canPublish={canUsePermission(activeResource.publishPermission)}
                  canReadLessons={canUsePermission('lessons:read')}
                  authenticated={Boolean(admin)}
                  onDirtyChange={handleDirtyChange}
                />
              ) : activeResource.kind === 'media' ? (
                <MediaScreen
                  key={JSON.stringify([displayAdmin?.id, activeResource.key])}
                  apiClient={resolvedApiClient}
                  canRead={canUsePermission(activeResource.readPermission)}
                  canUpload={canUsePermission(activeResource.writePermission)}
                  authenticated={Boolean(admin)}
                  onDirtyChange={handleDirtyChange}
                />
              ) : (
                <CmsEntityCrudScreen
                  key={JSON.stringify([displayAdmin?.id, activeResource.key])}
                  title={activeResource.label}
                  subtitle={activeResource.subtitle}
                  endpoint={activeResource.endpoint}
                  apiClient={resolvedApiClient}
                  columns={activeResource.columns}
                  fields={activeResource.fields}
                  searchFields={activeResource.searchFields}
                  hideConfig={activeResource.hideConfig}
                  jsonIdSync={activeResource.jsonIdSync}
                  saveRestoresHidden={activeResource.saveRestoresHidden}
                  validateEndpoint={activeResource.validateEndpoint}
                  renderFormExtras={activeResource.renderFormExtras}
                  getRecordLabel={activeResource.getRecordLabel}
                  canWrite={canUsePermission(activeResource.writePermission)}
                  canHide={canUsePermission(activeResource.hidePermission)}
                  onDirtyChange={handleDirtyChange}
                />
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
