import { createElement } from 'react';
import type {
  CmsColumnConfig,
  CmsFieldConfig,
  CmsHideConfig,
  CmsEntityCrudProps,
  CmsFormExtrasContext,
  CmsJsonIdSyncRule,
  CmsRecord,
} from '../crud/types';
import { StoryContentPreview, type StoryPreviewKind } from './StoryContentPreview';

const renderStoryContentPreview = (kind: StoryPreviewKind) => (context: CmsFormExtrasContext) =>
  createElement(StoryContentPreview, { kind, value: context.values.dataJson });

export interface CmsResourceDefinition<T extends CmsRecord = CmsRecord> {
  kind?: 'crud';
  key: string;
  label: string;
  subtitle: string;
  endpoint: string;
  readPermission: string;
  writePermission: string;
  hidePermission: string;
  hideConfig: CmsHideConfig;
  jsonIdSync?: CmsJsonIdSyncRule;
  saveRestoresHidden?: boolean;
  validateEndpoint?: string;
  renderFormExtras?: CmsEntityCrudProps<T>['renderFormExtras'];
  columns: CmsColumnConfig<T>[];
  fields: CmsFieldConfig[];
  searchFields: string[];
  getRecordLabel?: (record: T) => string;
}

/**
 * Danh mục tài nguyên học liệu thật của `api_e_kids` với mã quyền `tài-nguyên:hành-động`,
 * khai báo `nullable` khớp `prisma/schema.prisma`, quy tắc đồng bộ `dataJson.id` và cơ chế ẩn/khôi phục chuẩn.
 */
export type CmsResource = CmsResourceDefinition | {
  kind: 'media';
  key: 'media';
  label: string;
  readPermission: string;
  writePermission: string;
} | {
  kind: 'quiz';
  key: 'quiz';
  label: string;
  readPermission: string;
  writePermission: string;
  reviewPermission: string;
  publishPermission: string;
};

export const CMS_RESOURCES: readonly CmsResource[] = [
  {
    key: 'classes',
    label: 'Lớp học',
    subtitle: 'Quản lý danh mục lớp học (lớp 1–5)',
    endpoint: '/classes',
    readPermission: 'classes:read',
    writePermission: 'classes:write',
    hidePermission: 'classes:write',
    hideConfig: { mode: 'soft-delete', restoreMode: 'patch-deletedAt' },
    columns: [
      { key: 'id', label: 'Mã lớp' },
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Tên lớp' },
      { key: 'gradeLevel', label: 'Khối' },
      { key: 'sortOrder', label: 'Thứ tự' },
    ],
    fields: [
      {
        name: 'id',
        label: 'Mã lớp',
        type: 'text',
        required: true,
        nullable: false,
        readOnlyOnEdit: true,
      },
      { name: 'code', label: 'Code', type: 'text', required: true, nullable: false },
      { name: 'name', label: 'Tên lớp', type: 'text', required: true, nullable: false },
      { name: 'gradeLevel', label: 'Khối lớp', type: 'number', nullable: true },
      { name: 'description', label: 'Mô tả', type: 'textarea', nullable: true },
      { name: 'ageMin', label: 'Tuổi tối thiểu', type: 'number', nullable: true },
      { name: 'ageMax', label: 'Tuổi tối đa', type: 'number', nullable: true },
      {
        name: 'sortOrder',
        label: 'Thứ tự',
        type: 'number',
        nullable: false,
        defaultValue: 0,
      },
      { name: 'isActive', label: 'Đang hoạt động', type: 'boolean', defaultValue: true },
    ],
    searchFields: ['id', 'code', 'name', 'description'],
    getRecordLabel: (row) => String(row.name ?? row.code ?? row.id ?? ''),
  },
  {
    key: 'topics',
    label: 'Chủ đề',
    subtitle: 'Quản lý các chủ đề từ vựng và bài học',
    endpoint: '/topics',
    readPermission: 'topics:read',
    writePermission: 'topics:write',
    hidePermission: 'topics:write',
    hideConfig: {
      mode: 'patch-field',
      field: 'isActive',
      hiddenValue: false,
      activeValue: true,
      allowRestore: true,
    },
    columns: [
      { key: 'id', label: 'Mã chủ đề' },
      { key: 'nameVi', label: 'Tên tiếng Việt' },
      { key: 'nameEn', label: 'Tên tiếng Anh' },
      { key: 'sortOrder', label: 'Thứ tự' },
    ],
    fields: [
      {
        name: 'id',
        label: 'Mã chủ đề',
        type: 'text',
        required: true,
        nullable: false,
        readOnlyOnEdit: true,
      },
      {
        name: 'nameVi',
        label: 'Tên tiếng Việt',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'nameEn',
        label: 'Tên tiếng Anh',
        type: 'text',
        required: true,
        nullable: false,
      },
      { name: 'iconUrl', label: 'Đường dẫn biểu tượng', type: 'text', nullable: true },
      {
        name: 'colorHex',
        label: 'Mã màu',
        type: 'text',
        nullable: true,
        placeholder: '#2563EB',
      },
      {
        name: 'sortOrder',
        label: 'Thứ tự',
        type: 'number',
        nullable: false,
        defaultValue: 0,
      },
      { name: 'isActive', label: 'Đang hiển thị', type: 'boolean', defaultValue: true },
    ],
    searchFields: ['id', 'nameVi', 'nameEn'],
    getRecordLabel: (row) => String(row.nameVi ?? row.nameEn ?? row.id ?? ''),
  },
  {
    key: 'lessons',
    label: 'Bài học',
    subtitle: 'Quản lý bài học theo chủ đề (ẩn/hiện qua cờ xuất bản)',
    endpoint: '/lessons',
    readPermission: 'lessons:read',
    writePermission: 'lessons:write',
    hidePermission: 'lessons:write',
    hideConfig: {
      mode: 'patch-field',
      field: 'isPublished',
      hiddenValue: false,
      activeValue: true,
      allowRestore: true,
    },
    columns: [
      { key: 'id', label: 'Mã bài học' },
      { key: 'topicId', label: 'Chủ đề' },
      { key: 'titleVi', label: 'Tiêu đề tiếng Việt' },
      { key: 'titleEn', label: 'Tiêu đề tiếng Anh' },
      { key: 'sortOrder', label: 'Thứ tự' },
    ],
    fields: [
      {
        name: 'id',
        label: 'Mã bài học',
        type: 'text',
        required: true,
        nullable: false,
        readOnlyOnEdit: true,
      },
      { name: 'topicId', label: 'Mã chủ đề', type: 'text', required: true, nullable: false },
      {
        name: 'titleVi',
        label: 'Tiêu đề tiếng Việt',
        type: 'text',
        required: true,
        nullable: false,
      },
      {
        name: 'titleEn',
        label: 'Tiêu đề tiếng Anh',
        type: 'text',
        required: true,
        nullable: false,
      },
      { name: 'descriptionVi', label: 'Mô tả tiếng Việt', type: 'textarea', nullable: true },
      { name: 'level', label: 'Cấp độ', type: 'number', nullable: false, defaultValue: 1 },
      {
        name: 'sortOrder',
        label: 'Thứ tự',
        type: 'number',
        nullable: false,
        defaultValue: 0,
      },
      {
        name: 'minXpRequired',
        label: 'XP tối thiểu',
        type: 'number',
        nullable: false,
        defaultValue: 0,
      },
      {
        name: 'xpReward',
        label: 'XP thưởng',
        type: 'number',
        nullable: false,
        defaultValue: 50,
      },
      { name: 'isPublished', label: 'Đã xuất bản', type: 'boolean', defaultValue: true },
    ],
    searchFields: ['id', 'topicId', 'titleVi', 'titleEn'],
    getRecordLabel: (row) => String(row.titleVi ?? row.titleEn ?? row.id ?? ''),
  },
  {
    key: 'characters',
    label: 'Nhân vật truyện',
    subtitle: 'Quản lý nhân vật đồng hành và dữ liệu JSON có kiểm tra',
    endpoint: '/characters',
    readPermission: 'characters:read',
    writePermission: 'characters:write',
    hidePermission: 'characters:write',
    hideConfig: { mode: 'soft-delete', restoreMode: 'resave-dataJson' },
    jsonIdSync: {
      jsonField: 'dataJson',
      idField: 'id',
      jsonIdKey: 'id',
    },
    saveRestoresHidden: true,
    validateEndpoint: '/characters/validate',
    renderFormExtras: renderStoryContentPreview('character'),
    columns: [
      { key: 'id', label: 'Mã nhân vật' },
      { key: 'version', label: 'Phiên bản' },
      { key: 'sortOrder', label: 'Thứ tự' },
    ],
    fields: [
      {
        name: 'id',
        label: 'Mã nhân vật',
        type: 'text',
        required: true,
        nullable: false,
        readOnlyOnEdit: true,
      },
      {
        name: 'sortOrder',
        label: 'Thứ tự',
        type: 'number',
        nullable: false,
        defaultValue: 0,
      },
      {
        name: 'dataJson',
        label: 'Dữ liệu nhân vật (dataJson)',
        type: 'json',
        required: true,
        nullable: false,
        supportsRemoteValidate: true,
      },
    ],
    searchFields: ['id'],
    getRecordLabel: (row) => String(row.id ?? ''),
  },
  storyResource('story-episodes', 'Tập truyện', 'Mã tập truyện', 'episode', [
    { key: 'characterId', label: 'Mã nhân vật' },
    { key: 'episodeNo', label: 'Tập số' },
  ]),
  storyResource('bosses', 'Boss', 'Mã boss', 'boss', []),
  { kind: 'quiz', key: 'quiz', label: 'Quiz', readPermission: 'quizzes:read', writePermission: 'quizzes:write',
    reviewPermission: 'quizzes:review', publishPermission: 'quizzes:publish' },
  { kind: 'media', key: 'media', label: 'Thư viện media', readPermission: 'media:read', writePermission: 'media:write' },
];

function storyResource(
  key: 'story-episodes' | 'bosses',
  label: string,
  idLabel: string,
  kind: 'episode' | 'boss',
  extraColumns: CmsColumnConfig<CmsRecord>[],
): CmsResourceDefinition {
  const endpoint = `/${key}`;
  return {
    key,
    label,
    subtitle: kind === 'episode' ? 'Biên tập nội dung và các nhánh truyện' : 'Biên tập nhân vật thử thách và lời thoại',
    endpoint,
    readPermission: `${key}:read`,
    writePermission: `${key}:write`,
    hidePermission: `${key}:write`,
    hideConfig: { mode: 'soft-delete', restoreMode: 'resave-dataJson' },
    jsonIdSync: { jsonField: 'dataJson', idField: 'id', jsonIdKey: 'id' },
    saveRestoresHidden: true,
    validateEndpoint: `${endpoint}/validate`,
    renderFormExtras: renderStoryContentPreview(kind),
    columns: [{ key: 'id', label: idLabel }, ...extraColumns, { key: 'version', label: 'Phiên bản' }],
    fields: [
      { name: 'id', label: idLabel, type: 'text', required: true, nullable: false, readOnlyOnEdit: true },
      {
        name: 'dataJson',
        label: kind === 'episode' ? 'Dữ liệu tập truyện (dataJson)' : 'Dữ liệu boss (dataJson)',
        type: 'json',
        required: true,
        nullable: false,
        supportsRemoteValidate: true,
      },
    ],
    searchFields: kind === 'episode' ? ['id', 'characterId', 'episodeNo'] : ['id'],
    getRecordLabel: (row) => String(row.id ?? ''),
  };
}
