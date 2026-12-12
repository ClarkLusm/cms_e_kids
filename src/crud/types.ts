import type { ReactNode } from 'react';
import type { CmsApiClient } from '../api/cmsApiClient';

export type CmsRecord = Record<string, unknown> & {
  id?: string;
  version?: number;
  updatedAt?: number;
  deletedAt?: number | null;
  isActive?: boolean;
  isPublished?: boolean;
};

export type CmsFieldType = 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'json';

export type CmsHideConfig =
  | { mode: 'none' }
  | {
      mode: 'soft-delete';
      restoreMode?: 'none' | 'patch-deletedAt' | 'resave-dataJson';
    }
  | {
      mode: 'patch-field';
      field: string;
      hiddenValue: boolean | string | number;
      activeValue: boolean | string | number;
      allowRestore?: boolean;
    };

export interface CmsJsonIdSyncRule {
  /** Tên trường JSON chứa đối tượng có mã định danh (ví dụ: 'dataJson'). */
  jsonField: string;
  /** Tên trường mã trên biểu mẫu (ví dụ: 'id'). */
  idField: string;
  /** Khóa mã bên trong đối tượng JSON (mặc định: 'id'). */
  jsonIdKey?: string;
}

export interface CmsColumnConfig<T extends CmsRecord = CmsRecord> {
  key: (keyof T & string) | string;
  label: string;
  render?: (record: T) => ReactNode;
}

export interface CmsFieldOption {
  label: string;
  value: string;
}

export interface CmsFieldConfig {
  name: string;
  label: string;
  type: CmsFieldType;
  required?: boolean;
  /** Cột cho phép nhận `null` khi xóa trống lúc chỉnh sửa (khớp schema DB). */
  nullable?: boolean;
  readOnlyOnEdit?: boolean;
  placeholder?: string;
  helperText?: string;
  options?: CmsFieldOption[];
  defaultValue?: unknown;
  supportsRemoteValidate?: boolean;
}

export interface CmsFormExtrasContext {
  mode: 'create' | 'edit';
  values: Record<string, unknown>;
  setValue: (name: string, value: unknown) => void;
  initialRecord?: CmsRecord;
  apiClient: CmsApiClient;
  endpoint: string;
}

export interface CmsEntityCrudProps<T extends CmsRecord = CmsRecord> {
  title: string;
  subtitle?: string;
  endpoint: string;
  apiClient: CmsApiClient;
  columns: CmsColumnConfig<T>[];
  fields: CmsFieldConfig[];
  searchFields?: string[];
  pageSize?: number;
  hideConfig?: CmsHideConfig;
  jsonIdSync?: CmsJsonIdSyncRule;
  /** Bật khi lệnh lưu (`PATCH`) của tài nguyên tự đặt `deletedAt = null` làm hiện lại bản ghi đang ẩn. */
  saveRestoresHidden?: boolean;
  canWrite?: boolean;
  canHide?: boolean;
  getRecordLabel?: (record: T) => string;
  validateEndpoint?: string;
  renderFormExtras?: (ctx: CmsFormExtrasContext) => ReactNode;
  buildCreatePayload?: (values: Record<string, unknown>) => Record<string, unknown>;
  buildUpdatePayload?: (values: Record<string, unknown>, initialRecord: T) => Record<string, unknown>;
  onDirtyChange?: (dirty: boolean) => void;
}
