import { useId, useMemo, useState } from 'react';
import type { CmsApiClient } from '../api/cmsApiClient';
import { ApiErrorBanner } from '../components/ApiErrorBanner';

type ValidationReport = Awaited<ReturnType<CmsApiClient['validate']>>;
type ValidationDraft = { value: string; contextKey?: string };

export interface JsonFieldInputProps {
  inputId?: string;
  name: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  helperText?: string;
  externalError?: string;
  validationContextKey?: string;
  onValidate?: (parsedValue: unknown) => Promise<ValidationReport>;
}

const INVALID_JSON_MESSAGE =
  'Nội dung JSON chưa đúng cú pháp. Vui lòng kiểm tra dấu ngoặc, dấu nháy kép và dấu phẩy.';

/**
 * Multiline monospace JSON editor with live syntax checking, 2-space pretty formatting,
 * and optional remote API validation.
 */
export function JsonFieldInput({
  inputId: inputIdProp,
  name,
  label,
  value,
  onChange,
  disabled = false,
  required = false,
  placeholder,
  helperText,
  externalError,
  validationContextKey,
  onValidate,
}: JsonFieldInputProps) {
  const generatedId = useId();
  const inputId = inputIdProp ?? generatedId;
  const [validating, setValidating] = useState(false);
  // Only show validation for the exact draft and reconciled identity that was checked.
  const validationDraft = useMemo<ValidationDraft>(
    () => ({ value, contextKey: validationContextKey }),
    [value, validationContextKey],
  );
  const [report, setValidationResult] = useState<{ draft: ValidationDraft; result: ValidationReport } | null>(null);
  const [failure, setValidateApiError] = useState<{ draft: ValidationDraft; error: unknown } | null>(null);
  const validationResult = report?.draft === validationDraft ? report.result : null;
  const validateApiError = failure?.draft === validationDraft ? failure.error : null;
  const [localActionError, setLocalActionError] = useState<string | null>(null);

  const syntaxCheck = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) {
      return {
        empty: true,
        valid: true,
        parsed: undefined as unknown,
        error: null as string | null,
      };
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return { empty: false, valid: true, parsed, error: null as string | null };
    } catch {
      return {
        empty: false,
        valid: false,
        parsed: undefined as unknown,
        error: INVALID_JSON_MESSAGE,
      };
    }
  }, [value]);

  const handleTextChange = (nextValue: string) => {
    setValidationResult(null);
    setValidateApiError(null);
    setLocalActionError(null);
    onChange(nextValue);
  };

  const handleFormatJson = () => {
    setLocalActionError(null);
    if (syntaxCheck.empty) {
      return;
    }
    if (!syntaxCheck.valid) {
      setLocalActionError('Không thể định dạng khi JSON đang sai cú pháp.');
      return;
    }
    onChange(JSON.stringify(syntaxCheck.parsed, null, 2));
  };

  const handleRemoteValidate = async () => {
    if (!onValidate) {
      return;
    }
    setValidationResult(null);
    setValidateApiError(null);
    setLocalActionError(null);

    if (syntaxCheck.empty || !syntaxCheck.valid) {
      setLocalActionError('Vui lòng nhập JSON hợp lệ trước khi kiểm tra.');
      return;
    }

    setValidating(true);
    try {
      const report = await onValidate(syntaxCheck.parsed);
      setValidationResult({ draft: validationDraft, result: report });
    } catch (err) {
      setValidateApiError({ draft: validationDraft, error: err });
    } finally {
      setValidating(false);
    }
  };

  const displayError = syntaxCheck.error ?? localActionError ?? externalError ?? null;

  const describedByIds: string[] = [];
  if (helperText) {
    describedByIds.push(`${inputId}-help`);
  }
  if (displayError) {
    describedByIds.push(`${inputId}-error`);
  }
  const ariaDescribedBy = describedByIds.length > 0 ? describedByIds.join(' ') : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <label htmlFor={inputId} style={{ fontWeight: 600 }}>
          {label}
          {required ? <span style={{ color: '#dc2626' }}> *</span> : null}
        </label>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={handleFormatJson}
            disabled={disabled || syntaxCheck.empty}
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#f8fafc',
              color: '#0f172a',
              cursor: disabled || syntaxCheck.empty ? 'not-allowed' : 'pointer',
              fontSize: '13px',
            }}
          >
            Định dạng JSON
          </button>

          {onValidate ? (
            <button
              type="button"
              onClick={() => {
                void handleRemoteValidate();
              }}
              disabled={disabled || validating}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: '1px solid #93c5fd',
                backgroundColor: '#eff6ff',
                color: '#1d4ed8',
                cursor: disabled || validating ? 'not-allowed' : 'pointer',
                fontSize: '13px',
                fontWeight: 500,
              }}
            >
              {validating ? 'Đang kiểm tra...' : 'Kiểm tra'}
            </button>
          ) : null}
        </div>
      </div>

      <textarea
        id={inputId}
        name={name}
        aria-label={label}
        aria-required={required || undefined}
        aria-invalid={Boolean(displayError)}
        aria-describedby={ariaDescribedBy}
        value={value}
        onChange={(e) => handleTextChange(e.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        rows={8}
        spellCheck={false}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '10px 12px',
          borderRadius: '6px',
          border: `1px solid ${displayError ? '#dc2626' : '#cbd5e1'}`,
          fontFamily: 'var(--mono, ui-monospace, Consolas, monospace)',
          fontSize: '13px',
          lineHeight: 1.5,
          resize: 'vertical',
        }}
      />

      {helperText ? (
        <div id={`${inputId}-help`} style={{ fontSize: '12px', color: '#64748b' }}>
          {helperText}
        </div>
      ) : null}

      {displayError ? (
        <div id={`${inputId}-error`} role="alert" style={{ fontSize: '13px', color: '#dc2626' }}>
          {displayError}
        </div>
      ) : null}

      {validateApiError != null ? (
        <ApiErrorBanner
          error={validateApiError}
          onDismiss={() => setValidateApiError(null)}
        />
      ) : null}

      {validationResult ? (
        validationResult.valid ? (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '6px',
              backgroundColor: '#ecfdf5',
              border: '1px solid #a7f3d0',
              color: '#065f46',
              fontSize: '13px',
              fontWeight: 500,
            }}
          >
            Hợp lệ
          </div>
        ) : (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '6px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#92400e',
              fontSize: '13px',
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: '4px' }}>Chưa hợp lệ:</div>
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              {validationResult.issues.map((issue, idx) => (
                <li key={`${idx}-${issue}`}>{issue}</li>
              ))}
            </ul>
          </div>
        )
      ) : null}
    </div>
  );
}
