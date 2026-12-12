import { useState, type FormEvent } from 'react';
import { CmsApiError } from '../api/apiErrors';
import { useAuth } from './useAuth';

export interface AdminLoginScreenProps {
  onSuccess?: () => void;
}

function mapLoginErrorToVietnamese(error: unknown): string {
  if (error instanceof CmsApiError) {
    if (error.status === 401) {
      return 'Email hoặc mật khẩu không đúng.';
    }
    if (error.status === 423) {
      return 'Tài khoản tạm thời bị khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau.';
    }
    if (error.status === 429) {
      return 'Quá nhiều lần thử đăng nhập. Vui lòng đợi một lát rồi thử lại.';
    }
    if (error.status === 404 || error.status === 501) {
      return 'Máy chủ hiện chưa mở tính năng đăng nhập quản trị.';
    }
    if (error.status === 0 || error.kind === 'network') {
      return 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.';
    }
    if (error.status === 403) {
      return 'Tài khoản không có quyền quản trị.';
    }
    if (error.status === 400 && error.messages.length > 0) {
      return error.messages[0];
    }
    return error.title || 'Đăng nhập thất bại. Vui lòng thử lại sau.';
  }

  return 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.';
}

/**
 * Màn hình đăng nhập quản trị cho CMS E-Kids với thông báo lỗi tiếng Việt an toàn.
 */
export function AdminLoginScreen({ onSuccess }: AdminLoginScreenProps) {
  const { apiBaseUrl, authNotice, clearAuthNotice, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    clearAuthNotice();

    const trimmedEmail = email.trim();
    if (!trimmedEmail && !password.trim()) {
      setErrorMessage('Vui lòng nhập email và mật khẩu.');
      return;
    }
    if (!trimmedEmail) {
      setErrorMessage('Vui lòng nhập email quản trị.');
      return;
    }
    if (!password.trim()) {
      setErrorMessage('Vui lòng nhập mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login(trimmedEmail, password);
      onSuccess?.();
    } catch (error) {
      setErrorMessage(mapLoginErrorToVietnamese(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="cms-login-page">
      <section className="cms-card cms-login-card" aria-labelledby="cms-login-title">
        <header className="cms-login-header">
          <h1 id="cms-login-title">Đăng nhập quản trị E-Kids CMS</h1>
          <p className="cms-login-api-url">
            Máy chủ đang kết nối: <code>{apiBaseUrl}</code>
          </p>
        </header>

        {authNotice ? (
          <div className="cms-alert-warning" role="alert">
            {authNotice}
          </div>
        ) : null}

        {errorMessage ? (
          <div className="cms-alert-error" role="alert">
            {errorMessage}
          </div>
        ) : null}

        <form className="cms-login-form" onSubmit={handleSubmit} noValidate>
          <div className="cms-field">
            <label htmlFor="admin-email">Email quản trị</label>
            <input
              id="admin-email"
              name="email"
              type="email"
              className="cms-input"
              autoComplete="email"
              placeholder="admin@ekids.vn"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="cms-field">
            <label htmlFor="admin-password">Mật khẩu</label>
            <input
              id="admin-password"
              name="password"
              type="password"
              className="cms-input"
              autoComplete="current-password"
              placeholder="Nhập mật khẩu"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <button
            type="submit"
            className="cms-btn-primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
          </button>
        </form>

        <p className="cms-login-security-note">
          Phiên đăng nhập được bảo vệ tự động trên máy chủ để bảo đảm an toàn.
        </p>
      </section>
    </main>
  );
}
