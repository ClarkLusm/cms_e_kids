import { isCmsApiErrorShape } from '../crud/crudUtils';

export interface ApiErrorBannerProps {
  error: unknown;
  onDismiss?: () => void;
}

const NETWORK_ERROR_FRIENDLY_MESSAGE =
  'Không thể kết nối tới máy chủ. Vui lòng thử lại sau.';

function normalizeErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (/failed to fetch|networkerror/i.test(trimmed)) {
    return NETWORK_ERROR_FRIENDLY_MESSAGE;
  }
  return trimmed;
}

/**
 * Displays structured CMS API errors (400 validation issues, 409 conflicts, 401/403)
 * as well as generic Error instances inside an accessible alert banner.
 */
export function ApiErrorBanner({ error, onDismiss }: ApiErrorBannerProps) {
  if (error == null) {
    return null;
  }

  const structured = isCmsApiErrorShape(error);
  const messages = structured
    ? error.messages
        .map((msg) => normalizeErrorMessage(typeof msg === 'string' ? msg : String(msg)))
        .filter((msg) => msg.length > 0)
    : [];

  let fallbackMessage = 'Đã xảy ra lỗi không xác định.';
  if (!structured) {
    if (error instanceof Error && error.message.trim().length > 0) {
      fallbackMessage = normalizeErrorMessage(error.message);
    } else if (typeof error === 'string' && error.trim().length > 0) {
      fallbackMessage = normalizeErrorMessage(error);
    }
  } else if (
    messages.length === 0 &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0
  ) {
    fallbackMessage = normalizeErrorMessage(error.message);
  }

  const showStructuredFallback =
    structured &&
    messages.length === 0 &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0 &&
    fallbackMessage !== error.title.trim();

  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '12px',
        padding: '12px 16px',
        marginBottom: '16px',
        borderRadius: '8px',
        border: '1px solid #f5c2c7',
        backgroundColor: '#fef2f2',
        color: '#991b1b',
        textAlign: 'left',
      }}
    >
      <div style={{ flex: 1 }}>
        {structured ? (
          <>
            <div
              style={{
                fontWeight: 600,
                marginBottom: messages.length > 0 || showStructuredFallback ? '6px' : 0,
              }}
            >
              {error.title}
            </div>
            {messages.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: '20px' }}>
                {messages.map((msg, idx) => (
                  <li key={`${idx}-${msg}`}>{msg}</li>
                ))}
              </ul>
            ) : showStructuredFallback ? (
              <div>{fallbackMessage}</div>
            ) : null}
          </>
        ) : (
          <div>{fallbackMessage}</div>
        )}
      </div>

      {onDismiss ? (
        <button
          type="button"
          aria-label="Đóng thông báo lỗi"
          onClick={onDismiss}
          style={{
            padding: '4px 10px',
            borderRadius: '6px',
            border: '1px solid #fca5a5',
            backgroundColor: '#ffffff',
            color: '#991b1b',
            cursor: 'pointer',
            fontWeight: 500,
          }}
        >
          Đóng
        </button>
      ) : null}
    </div>
  );
}
