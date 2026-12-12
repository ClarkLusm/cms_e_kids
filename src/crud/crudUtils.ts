import type { CmsApiError } from '../api/apiErrors';
import type {
  CmsFieldConfig,
  CmsHideConfig,
  CmsJsonIdSyncRule,
  CmsRecord,
} from './types';

export type CmsApiErrorLike = Pick<CmsApiError, 'status' | 'title' | 'messages'> &
  Partial<Pick<CmsApiError, 'kind' | 'code' | 'message'>>;

export const SOFT_DELETE_SUPPORTED_ENDPOINTS = [
  '/characters',
  '/story-episodes',
  '/bosses',
  '/classes',
  '/media',
] as const;

function normalizeEndpointPath(endpoint: string): string {
  const trimmed = endpoint.trim();
  let rawPath = trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      rawPath = new URL(trimmed).pathname;
    } catch {
      rawPath = trimmed;
    }
  } else {
    const cutIdx = trimmed.search(/[?#]/);
    rawPath = cutIdx === -1 ? trimmed : trimmed.slice(0, cutIdx);
  }

  const segments = rawPath.split('/');
  const stack: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  return `/${stack.join('/')}`.toLowerCase();
}

/**
 * Checks whether the normalized CMS endpoint supports real DELETE soft-delete
 * (matching the 5 tables with deletedAt in api_e_kids).
 */
export function isSoftDeleteEndpointSupported(endpoint: string): boolean {
  const normalized = normalizeEndpointPath(endpoint);
  const withoutApiPrefix = normalized.startsWith('/api/')
    ? normalized.slice(4)
    : normalized;

  return (SOFT_DELETE_SUPPORTED_ENDPOINTS as readonly string[]).includes(
    withoutApiPrefix,
  );
}

/**
 * Duck-typed guard matching CmsApiError instances and compatible structured API error objects
 * without taking a runtime dependency on ../api/apiErrors.
 */
export function isCmsApiErrorShape(error: unknown): error is CmsApiErrorLike {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as Record<string, unknown>;
  return (
    typeof candidate.status === 'number' &&
    typeof candidate.title === 'string' &&
    Array.isArray(candidate.messages)
  );
}

/**
 * Returns true when a CMS record is hidden according to its hideConfig.
 */
export function isRecordHidden(record: CmsRecord, hideConfig?: CmsHideConfig): boolean {
  if (hideConfig?.mode === 'soft-delete') {
    return record.deletedAt != null;
  }
  if (hideConfig?.mode === 'patch-field') {
    return record[hideConfig.field] === hideConfig.hiddenValue;
  }
  return (
    record.deletedAt != null ||
    record.isActive === false ||
    record.isPublished === false
  );
}

function matchesSearchValue(
  value: unknown,
  normalizedQuery: string,
  allowObjectSerialization: boolean,
): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).toLowerCase().includes(normalizedQuery);
  }
  if (allowObjectSerialization && typeof value === 'object') {
    try {
      return JSON.stringify(value).toLowerCase().includes(normalizedQuery);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Case-insensitive client-side search across specified searchFields or all primitive record values.
 */
export function filterRecordsBySearch<T extends CmsRecord>(
  records: T[],
  query: string,
  searchFields?: string[],
): T[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return records;
  }

  const hasExplicitFields = Array.isArray(searchFields) && searchFields.length > 0;
  return records.filter((record) => {
    if (hasExplicitFields) {
      return searchFields.some((field) =>
        matchesSearchValue(record[field], normalizedQuery, true),
      );
    }
    return Object.values(record).some((value) =>
      matchesSearchValue(value, normalizedQuery, false),
    );
  });
}

function normalizeInitialFieldValue(field: CmsFieldConfig, rawValue: unknown): unknown {
  if (field.type === 'json') {
    if (rawValue === undefined || rawValue === null) {
      return '';
    }
    if (typeof rawValue === 'object') {
      return JSON.stringify(rawValue, null, 2);
    }
    return String(rawValue);
  }

  if (field.type === 'boolean') {
    return Boolean(rawValue);
  }

  if (field.type === 'number') {
    if (rawValue === undefined || rawValue === null) {
      return '';
    }
    return String(rawValue);
  }

  if (rawValue === undefined || rawValue === null) {
    return '';
  }
  return String(rawValue);
}

/**
 * Builds initial controlled form state from field definitions and an optional existing record.
 */
export function buildInitialFormValues(
  fields: CmsFieldConfig[],
  record?: CmsRecord,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const rawValue = record ? record[field.name] : field.defaultValue;
    values[field.name] = normalizeInitialFieldValue(field, rawValue);
  }
  return values;
}

/**
 * Compares two controlled form value maps to detect unsaved user edits.
 */
export function areFormValuesEqual(
  fields: CmsFieldConfig[],
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean {
  for (const field of fields) {
    if (left[field.name] !== right[field.name]) {
      return false;
    }
  }
  return true;
}

function handleEmptyFieldValue(
  field: CmsFieldConfig,
  mode: 'create' | 'edit',
): { included: boolean; value?: unknown; error?: string } {
  if (field.required) {
    return { included: false, error: `${field.label} là bắt buộc.` };
  }
  if (field.nullable === false) {
    return { included: false, error: `${field.label} không được để trống.` };
  }
  if (mode === 'edit') {
    if (field.nullable === true) {
      return { included: true, value: null };
    }
    return { included: false, error: `${field.label} không được để trống.` };
  }
  return { included: false };
}

function parseSingleFieldValue(
  field: CmsFieldConfig,
  raw: unknown,
  mode: 'create' | 'edit',
): { included: boolean; value?: unknown; error?: string } {
  if (field.type === 'boolean') {
    return { included: true, value: Boolean(raw) };
  }

  if (field.type === 'number') {
    const isEmpty =
      raw === undefined ||
      raw === null ||
      (typeof raw === 'string' && raw.trim() === '');

    if (isEmpty) {
      return handleEmptyFieldValue(field, mode);
    }

    const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(num)) {
      return { included: false, error: `${field.label} phải là số hợp lệ.` };
    }
    return { included: true, value: num };
  }

  if (field.type === 'json') {
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed === '') {
        return handleEmptyFieldValue(field, mode);
      }
      try {
        const parsed: unknown = JSON.parse(trimmed);
        return { included: true, value: parsed };
      } catch {
        return { included: false, error: `${field.label} không phải JSON hợp lệ.` };
      }
    }

    if (raw === undefined || raw === null) {
      return handleEmptyFieldValue(field, mode);
    }

    return { included: true, value: raw };
  }

  const str = raw === undefined || raw === null ? '' : String(raw);
  if (str.trim() === '') {
    return handleEmptyFieldValue(field, mode);
  }

  const normalized = field.type === 'textarea' ? str : str.trim();
  return { included: true, value: normalized };
}

/**
 * Validates and converts controlled form values into a clean API payload.
 * In edit mode, readOnlyOnEdit fields are omitted; emptied fields send `null` ONLY if `nullable: true`,
 * and non-nullable fields report an inline validation error instead of sending `null` to NOT NULL columns.
 */
export function parseFormValuesToPayload(
  fields: CmsFieldConfig[],
  values: Record<string, unknown>,
  mode: 'create' | 'edit' = 'create',
): { payload?: Record<string, unknown>; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const payload: Record<string, unknown> = {};

  for (const field of fields) {
    if (mode === 'edit' && field.readOnlyOnEdit) {
      continue;
    }
    const result = parseSingleFieldValue(field, values[field.name], mode);
    if (result.error) {
      fieldErrors[field.name] = result.error;
    } else if (result.included) {
      payload[field.name] = result.value;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { fieldErrors };
  }

  return { payload, fieldErrors: {} };
}

/**
 * Reconciles a resource's JSON payload ID against the form ID according to `CmsJsonIdSyncRule`:
 * - Missing JSON ID -> auto-fills with form ID.
 * - Mismatched JSON ID -> returns an error anchored to the JSON field so POST/PATCH/validate is blocked.
 */
export function reconcileJsonId(
  payload: Record<string, unknown>,
  rule: CmsJsonIdSyncRule,
  fallbackFormId?: string,
):
  | { ok: true; resolvedId?: string; payload: Record<string, unknown> }
  | { ok: false; fieldName: string; error: string } {
  const jsonIdKey = rule.jsonIdKey ?? 'id';
  const rawPayloadId = payload[rule.idField];
  const formId =
    (typeof rawPayloadId === 'string' ? rawPayloadId.trim() : '') ||
    (fallbackFormId?.trim() ?? '');

  const rawJson = payload[rule.jsonField];
  if (rawJson === undefined || rawJson === null) {
    return {
      ok: true,
      resolvedId: formId || undefined,
      payload,
    };
  }

  if (typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    return {
      ok: false,
      fieldName: rule.jsonField,
      error: 'Dữ liệu JSON phải là một đối tượng hợp lệ.',
    };
  }

  const jsonObj = rawJson as Record<string, unknown>;
  const rawJsonId = jsonObj[jsonIdKey];

  const isJsonIdMissing =
    rawJsonId === undefined ||
    rawJsonId === null ||
    (typeof rawJsonId === 'string' && rawJsonId.trim() === '');

  if (isJsonIdMissing) {
    if (!formId) {
      return {
        ok: true,
        resolvedId: undefined,
        payload,
      };
    }
    return {
      ok: true,
      resolvedId: formId,
      payload: {
        ...payload,
        [rule.jsonField]: {
          ...jsonObj,
          [jsonIdKey]: formId,
        },
      },
    };
  }

  if (typeof rawJsonId !== 'string') {
    return {
      ok: false,
      fieldName: rule.jsonField,
      error: `Thuộc tính "${jsonIdKey}" trong dữ liệu JSON phải là chuỗi ký tự.`,
    };
  }

  const trimmedJsonId = rawJsonId.trim();
  if (formId && trimmedJsonId !== formId) {
    return {
      ok: false,
      fieldName: rule.jsonField,
      error: `Mã trong dữ liệu JSON ("${trimmedJsonId}") không khớp với mã trên biểu mẫu ("${formId}").`,
    };
  }

  return {
    ok: true,
    resolvedId: formId || trimmedJsonId,
    payload: {
      ...payload,
      [rule.jsonField]: {
        ...jsonObj,
        [jsonIdKey]: trimmedJsonId,
      },
    },
  };
}

/**
 * Builds a best-effort payload for remote JSON validation without blocking on unrelated incomplete fields.
 */
export function buildPermissivePayload(
  fields: CmsFieldConfig[],
  values: Record<string, unknown>,
  overrideFieldName?: string,
  overrideValue?: unknown,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    if (overrideFieldName && field.name === overrideFieldName) {
      payload[field.name] = overrideValue;
      continue;
    }
    const result = parseSingleFieldValue(field, values[field.name], 'create');
    if (result.included) {
      payload[field.name] = result.value;
    }
  }
  return payload;
}

/**
 * Safely formats a millisecond timestamp into a readable Vietnamese locale string.
 */
export function formatTimestamp(ts?: number | null): string {
  if (ts === null || ts === undefined || typeof ts !== 'number' || !Number.isFinite(ts)) {
    return '—';
  }
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  try {
    return date.toLocaleString('vi-VN');
  } catch {
    return date.toISOString();
  }
}
