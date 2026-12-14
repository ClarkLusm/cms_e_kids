import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { CmsApiClient } from '../api/cmsApiClient';
import { ApiErrorBanner } from '../components/ApiErrorBanner';
import {
  areFormValuesEqual,
  buildInitialFormValues,
  buildPermissivePayload,
  formatTimestamp,
  isRecordHidden,
  parseFormValuesToPayload,
  reconcileJsonId,
} from './crudUtils';
import { JsonFieldInput } from './JsonFieldInput';
import type {
  CmsFieldConfig,
  CmsFormExtrasContext,
  CmsHideConfig,
  CmsJsonIdSyncRule,
  CmsRecord,
} from './types';

export interface CmsEntityFormProps<T extends CmsRecord = CmsRecord> {
  mode: 'create' | 'edit';
  fields: CmsFieldConfig[];
  initialRecord?: T;
  apiClient: CmsApiClient;
  endpoint: string;
  hideConfig?: CmsHideConfig;
  jsonIdSync?: CmsJsonIdSyncRule;
  saveRestoresHidden?: boolean;
  validateEndpoint?: string;
  renderFormExtras?: (ctx: CmsFormExtrasContext) => ReactNode;
  buildCreatePayload?: (values: Record<string, unknown>) => Record<string, unknown>;
  buildUpdatePayload?: (
    values: Record<string, unknown>,
    initialRecord: T,
  ) => Record<string, unknown>;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (savedRecord: T) => void | Promise<void>;
  onCancel: () => void;
}

function isNotFoundApiError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as Record<string, unknown>;
  return candidate.status === 404 || candidate.kind === 'not_found';
}

/**
 * Schema-driven create/edit form supporting all CmsFieldType variants, sync metadata display,
 * inline validation with focus/scroll, duplicate-ID & JSON-ID sync guard, hidden-restore
 * confirmation, unsaved-changes guard, remote JSON validation, and custom extras.
 */
export function CmsEntityForm<T extends CmsRecord = CmsRecord>({
  mode,
  fields,
  initialRecord,
  apiClient,
  endpoint,
  hideConfig,
  jsonIdSync,
  saveRestoresHidden = false,
  validateEndpoint,
  renderFormExtras,
  buildCreatePayload,
  buildUpdatePayload,
  onDirtyChange,
  onSaved,
  onCancel,
}: CmsEntityFormProps<T>) {
  const formIdPrefix = useId();
  const [initialValues] = useState<Record<string, unknown>>(() =>
    buildInitialFormValues(fields, mode === 'edit' ? initialRecord : undefined),
  );
  const [values, setValues] = useState<Record<string, unknown>>(initialValues);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitErrorSeq, setSubmitErrorSeq] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmRestoreSave, setConfirmRestoreSave] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  const isDirty = useMemo(
    () => !areFormValuesEqual(fields, initialValues, values),
    [fields, initialValues, values],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty]);

  useEffect(() => {
    if (!submitError || submitErrorSeq === 0) {
      return;
    }
    const bannerEl = errorBannerRef.current;
    if (bannerEl) {
      bannerEl.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      bannerEl.focus();
    }
  }, [submitError, submitErrorSeq]);

  const showSubmitError = useCallback((err: unknown) => {
    setSubmitError(err);
    setSubmitErrorSeq((seq) => seq + 1);
  }, []);

  const focusFirstFieldError = useCallback(
    (errors: Record<string, string>) => {
      const firstField = fields.find((f) => Boolean(errors[f.name]));
      if (!firstField) {
        return;
      }
      const targetId = `${formIdPrefix}-${firstField.name}`;
      queueMicrotask(() => {
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          el.focus();
        }
      });
    },
    [fields, formIdPrefix],
  );

  const setValue = useCallback((name: string, nextValue: unknown) => {
    setValues((prev) => ({ ...prev, [name]: nextValue }));
    setConfirmRestoreSave(false);
    setConfirmCancel(false);
    setFieldErrors((prev) => {
      if (!(name in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }, []);

  const hiddenInEdit =
    mode === 'edit' && initialRecord ? isRecordHidden(initialRecord, hideConfig) : false;
  const willRestoreOnSave = Boolean(saveRestoresHidden && mode === 'edit' && hiddenInEdit);

  const prepareValidatedPayload = () => {
    const parsed = parseFormValuesToPayload(fields, values, mode);
    if (!parsed.payload || Object.keys(parsed.fieldErrors).length > 0) {
      setFieldErrors(parsed.fieldErrors);
      focusFirstFieldError(parsed.fieldErrors);
      return null;
    }

    let payload = parsed.payload;
    let resolvedId: string | undefined =
      typeof payload.id === 'string' && payload.id.trim().length > 0
        ? payload.id.trim()
        : mode === 'edit'
          ? initialRecord?.id
          : undefined;

    if (jsonIdSync) {
      const fallbackId =
        mode === 'edit'
          ? initialRecord?.id
          : typeof values[jsonIdSync.idField] === 'string'
            ? (values[jsonIdSync.idField] as string)
            : undefined;
      const reconciled = reconcileJsonId(payload, jsonIdSync, fallbackId);
      if (!reconciled.ok) {
        const nextErrors = { [reconciled.fieldName]: reconciled.error };
        setFieldErrors(nextErrors);
        focusFirstFieldError(nextErrors);
        return null;
      }
      payload = reconciled.payload;
      resolvedId = reconciled.resolvedId ?? resolvedId;
    }

    return { payload, resolvedId };
  };

  const executeSave = async (
    validatedPayload: Record<string, unknown>,
    resolvedId?: string,
  ) => {
    setFieldErrors({});
    setConfirmRestoreSave(false);
    setConfirmCancel(false);
    setSubmitting(true);

    try {
      let savedRecord: T;
      if (mode === 'edit' && initialRecord) {
        const finalPayload = buildUpdatePayload
          ? buildUpdatePayload(validatedPayload, initialRecord)
          : validatedPayload;
        const targetId = initialRecord.id ?? '';
        savedRecord = await apiClient.update<T>(endpoint, targetId, finalPayload);
      } else {
        const finalPayload = buildCreatePayload
          ? buildCreatePayload(validatedPayload)
          : validatedPayload;

        const candidateId =
          resolvedId?.trim() ||
          (typeof finalPayload.id === 'string' ? finalPayload.id.trim() : '');

        if (candidateId.length > 0) {
          let alreadyExists = false;

          try {
            await apiClient.get(endpoint, candidateId);
            alreadyExists = true;
          } catch (checkErr) {
            if (!isNotFoundApiError(checkErr)) {
              showSubmitError(checkErr);
              return;
            }
          }

          if (alreadyExists) {
            showSubmitError({
              status: 409,
              kind: 'conflict',
              title: 'Mã bản ghi đã tồn tại',
              messages: [
                `Mã "${candidateId}" đã tồn tại. Vui lòng chọn mã khác hoặc mở bản ghi hiện có để chỉnh sửa.`,
              ],
            });
            return;
          }
        }

        savedRecord = await apiClient.create<T>(endpoint, finalPayload);
      }
      onDirtyChange?.(false);
      await onSaved(savedRecord);
    } catch (err) {
      showSubmitError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setConfirmCancel(false);

    const prepared = prepareValidatedPayload();
    if (!prepared) {
      return;
    }

    if (willRestoreOnSave) {
      if (!confirmRestoreSave) {
        setConfirmRestoreSave(true);
      }
      return;
    }

    await executeSave(prepared.payload, prepared.resolvedId);
  };

  const handleConfirmRestoreSave = async () => {
    setSubmitError(null);
    const prepared = prepareValidatedPayload();
    if (!prepared) {
      setConfirmRestoreSave(false);
      return;
    }
    await executeSave(prepared.payload, prepared.resolvedId);
  };

  const handleCancelClick = () => {
    if (!isDirty) {
      onCancel();
      return;
    }
    setConfirmRestoreSave(false);
    setConfirmCancel(true);
  };

  const extrasContext: CmsFormExtrasContext = {
    mode,
    values,
    setValue,
    initialRecord,
    apiClient,
    endpoint,
  };

  const renderField = (field: CmsFieldConfig) => {
    const inputId = `${formIdPrefix}-${field.name}`;
    const isLocked = submitting || (mode === 'edit' && Boolean(field.readOnlyOnEdit));
    const errorMsg = fieldErrors[field.name];
    const currentVal = values[field.name];

    const describedByIds: string[] = [];
    if (field.helperText) {
      describedByIds.push(`${inputId}-help`);
    }
    if (errorMsg) {
      describedByIds.push(`${inputId}-error`);
    }
    const ariaDescribedBy = describedByIds.length > 0 ? describedByIds.join(' ') : undefined;

    if (field.type === 'json') {
      return (
        <JsonFieldInput
          key={field.name}
          inputId={inputId}
          name={field.name}
          label={field.label}
          value={typeof currentVal === 'string' ? currentVal : ''}
          onChange={(next) => setValue(field.name, next)}
          disabled={isLocked}
          required={field.required}
          placeholder={field.placeholder}
          helperText={field.helperText}
          externalError={errorMsg}
          validationContextKey={
            jsonIdSync?.jsonField === field.name
              ? String(values[jsonIdSync.idField] ?? initialRecord?.id ?? '')
              : undefined
          }
          onValidate={
            field.supportsRemoteValidate
              ? async (parsedJson) => {
                  let payload = buildPermissivePayload(
                    fields,
                    values,
                    field.name,
                    parsedJson,
                  );
                  if (jsonIdSync && jsonIdSync.jsonField === field.name) {
                    const fallbackId =
                      mode === 'edit'
                        ? initialRecord?.id
                        : typeof values[jsonIdSync.idField] === 'string'
                          ? (values[jsonIdSync.idField] as string)
                          : undefined;
                    const reconciled = reconcileJsonId(payload, jsonIdSync, fallbackId);
                    if (!reconciled.ok) {
                      const nextErrors = { [reconciled.fieldName]: reconciled.error };
                      setFieldErrors((prev) => ({ ...prev, ...nextErrors }));
                      focusFirstFieldError(nextErrors);
                      return { valid: false, issues: [reconciled.error] };
                    }
                    payload = reconciled.payload;
                  }
                  const targetEndpoint = validateEndpoint ?? `${endpoint}/validate`;
                  return apiClient.validate(targetEndpoint, payload);
                }
              : undefined
          }
        />
      );
    }

    if (field.type === 'boolean') {
      return (
        <div key={field.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label
            htmlFor={inputId}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}
          >
            <input
              id={inputId}
              name={field.name}
              type="checkbox"
              checked={Boolean(currentVal)}
              onChange={(e) => setValue(field.name, e.target.checked)}
              disabled={isLocked}
              aria-invalid={Boolean(errorMsg)}
              aria-describedby={ariaDescribedBy}
            />
            <span>{field.label}</span>
          </label>
          {field.helperText ? (
            <div id={`${inputId}-help`} style={{ fontSize: '12px', color: '#64748b' }}>
              {field.helperText}
            </div>
          ) : null}
          {errorMsg ? (
            <div id={`${inputId}-error`} role="alert" style={{ fontSize: '13px', color: '#dc2626' }}>
              {errorMsg}
            </div>
          ) : null}
        </div>
      );
    }

    const commonControlStyle = {
      width: '100%',
      boxSizing: 'border-box' as const,
      padding: '8px 12px',
      borderRadius: '6px',
      border: `1px solid ${errorMsg ? '#dc2626' : '#cbd5e1'}`,
      fontSize: '14px',
    };

    return (
      <div key={field.name} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <label htmlFor={inputId} style={{ fontWeight: 600 }}>
          {field.label}
          {field.required || field.nullable === false ? (
            <span style={{ color: '#dc2626' }}> *</span>
          ) : null}
        </label>

        {field.type === 'textarea' ? (
          <textarea
            id={inputId}
            name={field.name}
            value={typeof currentVal === 'string' ? currentVal : ''}
            onChange={(e) => setValue(field.name, e.target.value)}
            disabled={isLocked}
            placeholder={field.placeholder}
            aria-required={field.required || field.nullable === false}
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={ariaDescribedBy}
            rows={4}
            style={{ ...commonControlStyle, resize: 'vertical' }}
          />
        ) : field.type === 'select' ? (
          <select
            id={inputId}
            name={field.name}
            value={typeof currentVal === 'string' ? currentVal : ''}
            onChange={(e) => setValue(field.name, e.target.value)}
            disabled={isLocked}
            aria-required={field.required || field.nullable === false}
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={ariaDescribedBy}
            style={commonControlStyle}
          >
            <option value="">-- Chọn --</option>
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={inputId}
            name={field.name}
            type={field.type === 'number' ? 'number' : 'text'}
            value={
              typeof currentVal === 'string' || typeof currentVal === 'number'
                ? String(currentVal)
                : ''
            }
            onChange={(e) => setValue(field.name, e.target.value)}
            disabled={isLocked}
            placeholder={field.placeholder}
            aria-required={field.required || field.nullable === false}
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={ariaDescribedBy}
            style={commonControlStyle}
          />
        )}

        {field.helperText ? (
          <div id={`${inputId}-help`} style={{ fontSize: '12px', color: '#64748b' }}>
            {field.helperText}
          </div>
        ) : null}

        {errorMsg ? (
          <div id={`${inputId}-error`} role="alert" style={{ fontSize: '13px', color: '#dc2626' }}>
            {errorMsg}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        textAlign: 'left',
      }}
    >
      {mode === 'edit' && initialRecord ? (
        <div
          aria-label="Thông tin đồng bộ"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '16px',
            alignItems: 'center',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            fontSize: '13px',
            color: '#334155',
          }}
        >
          <span>
            <strong>Mã bản ghi:</strong> {initialRecord.id ?? '—'}
          </span>
          <span>
            <strong>Phiên bản:</strong> {initialRecord.version ?? '—'}
          </span>
          <span>
            <strong>Cập nhật lúc:</strong> {formatTimestamp(initialRecord.updatedAt)}
          </span>
          <span>
            <strong>Trạng thái:</strong>{' '}
            <span
              style={{
                display: 'inline-block',
                padding: '2px 8px',
                borderRadius: '999px',
                fontWeight: 600,
                backgroundColor: hiddenInEdit ? '#fee2e2' : '#dcfce7',
                color: hiddenInEdit ? '#991b1b' : '#166534',
              }}
            >
              {hiddenInEdit ? 'Đã ẩn' : 'Hoạt động'}
            </span>
          </span>
        </div>
      ) : null}

      <div ref={errorBannerRef} tabIndex={-1} style={{ outline: 'none' }}>
        <ApiErrorBanner error={submitError} onDismiss={() => setSubmitError(null)} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {fields.map((field) => renderField(field))}
      </div>

      {renderFormExtras ? <div>{renderFormExtras(extrasContext)}</div> : null}

      {confirmRestoreSave ? (
        <div
          role="alert"
          style={{
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid #fcd34d',
            backgroundColor: '#fffbeb',
            color: '#92400e',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <span>
            Bản ghi này đang bị ẩn. Lưu thay đổi sẽ đồng thời hiện lại bản ghi cho ứng dụng.
            Bạn có chắc muốn tiếp tục?
          </span>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmRestoreSave(false)}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                cursor: submitting ? 'not-allowed' : 'pointer',
              }}
            >
              Quay lại
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                void handleConfirmRestoreSave();
              }}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#d97706',
                color: '#ffffff',
                cursor: submitting ? 'not-allowed' : 'pointer',
                fontWeight: 600,
              }}
            >
              Xác nhận lưu và hiện lại
            </button>
          </div>
        </div>
      ) : null}

      {confirmCancel ? (
        <div
          role="alert"
          style={{
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid #fecaca',
            backgroundColor: '#fef2f2',
            color: '#991b1b',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <span>Bạn có thay đổi chưa lưu. Bạn có chắc muốn hủy và bỏ các thay đổi này?</span>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => setConfirmCancel(false)}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                cursor: 'pointer',
              }}
            >
              Tiếp tục soạn
            </button>
            <button
              type="button"
              onClick={() => {
                onDirtyChange?.(false);
                onCancel();
              }}
              style={{
                padding: '6px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#dc2626',
                color: '#ffffff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Bỏ thay đổi
            </button>
          </div>
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '8px' }}>
        <button
          type="button"
          onClick={handleCancelClick}
          disabled={submitting}
          style={{
            padding: '8px 16px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            cursor: submitting ? 'not-allowed' : 'pointer',
            fontWeight: 500,
          }}
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={submitting || confirmRestoreSave}
          style={{
            padding: '8px 18px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: submitting || confirmRestoreSave ? '#93c5fd' : '#2563eb',
            color: '#ffffff',
            cursor: submitting || confirmRestoreSave ? 'not-allowed' : 'pointer',
            fontWeight: 600,
          }}
        >
          {submitting
            ? 'Đang lưu...'
            : willRestoreOnSave
              ? 'Lưu và hiện lại'
              : 'Lưu'}
        </button>
      </div>
    </form>
  );
}
