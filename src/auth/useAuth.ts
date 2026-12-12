import { useContext } from 'react';
import { AuthContext, type AuthContextValue } from './authContextStore';

/**
 * Hook truy cập trạng thái và thao tác xác thực admin từ `AuthProvider`.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth phải được sử dụng bên trong AuthProvider.');
  }
  return ctx;
}
