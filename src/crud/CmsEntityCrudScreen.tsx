import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiErrorBanner } from '../components/ApiErrorBanner';
import { CmsEntityForm } from './CmsEntityForm';
import {
  filterRecordsBySearch,
  isRecordHidden,
  isSoftDeleteEndpointSupported,
} from './crudUtils';
import type { CmsEntityCrudProps, CmsHideConfig, CmsRecord } from './types';

type CrudViewState<T extends CmsRecord> =
  | { type: 'list' }
  | { type: 'create' }
  | { type: 'edit'; record: T };

const DEFAULT_HIDE_CONFIG: CmsHideConfig = { mode: 'none' };
const SEARCH_FETCH_LIMIT = 500;

function renderCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? 'Có' : 'Không';
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '[Object]';
    }
  }
  return String(value);
}

function resolveRecordLabel<T extends CmsRecord>(
  record: T,
  getRecordLabel?: (record: T) => string,
): string {
  if (getRecordLabel) {
    const custom = getRecordLabel(record).trim();
    if (custom.length > 0) {
      return custom;
    }
  }
  for (const key of ['name', 'title', 'label', 'code', 'id'] as const) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return 'mục này';
}

/**
 * Generic CMS entity CRUD screen providing paginated listing, full-dataset search,
 * capability-gated soft-hide/restore workflows, status announcements, and schema-driven forms.
 */
export function CmsEntityCrudScreen<T extends CmsRecord = CmsRecord>({
  title,
  subtitle,
  endpoint,
  apiClient,
  columns,
  fields,
  searchFields,
  pageSize = 20,
  hideConfig = DEFAULT_HIDE_CONFIG,
  jsonIdSync,
  saveRestoresHidden = false,
  canWrite = false,
  canHide = false,
  getRecordLabel,
  validateEndpoint,
  renderFormExtras,
  buildCreatePayload,
  buildUpdatePayload,
  onDirtyChange,
}: CmsEntityCrudProps<T>) {
  const [view, setView] = useState<CrudViewState<T>>({ type: 'list' });
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState(0);
  const [serverHasNextPage, setServerHasNextPage] = useState(false);
  const [searchLimitReached, setSearchLimitReached] = useState(false);
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<unknown>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmHideId, setConfirmHideId] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const requestSeqRef = useRef(0);

  const canUseSoftDelete =
    hideConfig.mode === 'soft-delete' && isSoftDeleteEndpointSupported(endpoint);
  const hideActionEnabled =
    canWrite && canHide && (hideConfig.mode === 'patch-field' || canUseSoftDelete);
  const supportsHideFilter =
    hideConfig.mode === 'patch-field' || canUseSoftDelete;

  const canRestore = (() => {
    if (!canWrite || !canHide) {
      return false;
    }
    if (hideConfig.mode === 'patch-field') {
      return hideConfig.allowRestore !== false;
    }
    if (hideConfig.mode === 'soft-delete' && canUseSoftDelete) {
      return (
        hideConfig.restoreMode === 'patch-deletedAt' ||
        hideConfig.restoreMode === 'resave-dataJson'
      );
    }
    return false;
  })();

  const hideMode = hideConfig.mode;
  const hidePatchField = hideConfig.mode === 'patch-field' ? hideConfig.field : undefined;
  const hidePatchActiveValue =
    hideConfig.mode === 'patch-field' ? hideConfig.activeValue : undefined;

  const trimmedSearch = searchQuery.trim();
  const isSearching = trimmedSearch.length > 0;
  const effectiveLimit = isSearching ? SEARCH_FETCH_LIMIT : pageSize + 1;
  const effectiveOffset = isSearching ? 0 : page * pageSize;

  const triggerReload = useCallback(() => {
    setLoading(true);
    setListError(null);
    setConfirmHideId(null);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (view.type !== 'list') {
      return;
    }

    const reqId = ++requestSeqRef.current;
    const query: Record<string, string | number | boolean | undefined> = {
      limit: effectiveLimit,
      offset: effectiveOffset,
    };

    if (hideMode === 'patch-field' && hidePatchField && !includeDeleted) {
      query[hidePatchField] = hidePatchActiveValue;
    } else if (hideMode === 'soft-delete' && canUseSoftDelete && includeDeleted) {
      query.includeDeleted = true;
    }

    apiClient
      .list<T>(endpoint, query)
      .then((rows) => {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        if (isSearching) {
          setItems(rows);
          setServerHasNextPage(false);
          setSearchLimitReached(rows.length >= SEARCH_FETCH_LIMIT);
        } else {
          setServerHasNextPage(rows.length > pageSize);
          setItems(rows.slice(0, pageSize));
          setSearchLimitReached(false);
        }
        setListError(null);
        setConfirmHideId(null);
      })
      .catch((err) => {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setListError(err);
      })
      .finally(() => {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
        }
      });
  }, [
    apiClient,
    canUseSoftDelete,
    effectiveLimit,
    effectiveOffset,
    endpoint,
    hideMode,
    hidePatchActiveValue,
    hidePatchField,
    includeDeleted,
    isSearching,
    pageSize,
    reloadTick,
    view.type,
  ]);

  const { visibleItems, hasNextPage } = useMemo(() => {
    const activeFiltered =
      !supportsHideFilter || includeDeleted
        ? items
        : items.filter((row) => !isRecordHidden(row, hideConfig));

    if (!isSearching) {
      return {
        visibleItems: activeFiltered,
        hasNextPage: serverHasNextPage,
      };
    }

    const searched = filterRecordsBySearch(activeFiltered, trimmedSearch, searchFields);
    const start = page * pageSize;
    const end = start + pageSize;
    return {
      visibleItems: searched.slice(start, end),
      hasNextPage: searched.length > end,
    };
  }, [
    hideConfig,
    includeDeleted,
    isSearching,
    items,
    page,
    pageSize,
    searchFields,
    serverHasNextPage,
    supportsHideFilter,
    trimmedSearch,
  ]);

  const handleConfirmHide = async (record: T) => {
    if (!hideActionEnabled) {
      return;
    }
    const id = record.id;
    if (!id) {
      setListError(new Error('Không tìm thấy mã của mục cần ẩn.'));
      setConfirmHideId(null);
      return;
    }

    setMutatingId(id);
    setListError(null);
    setStatusMessage(null);

    try {
      if (hideConfig.mode === 'soft-delete' && canUseSoftDelete) {
        await apiClient.softDelete(endpoint, id);
      } else if (hideConfig.mode === 'patch-field') {
        await apiClient.update<T>(endpoint, id, {
          [hideConfig.field]: hideConfig.hiddenValue,
        });
      } else {
        return;
      }
      setConfirmHideId(null);
      setStatusMessage('Đã ẩn mục đã chọn.');
      triggerReload();
    } catch (err) {
      setConfirmHideId(null);
      setListError(err);
    } finally {
      setMutatingId(null);
    }
  };

  const handleRestore = async (record: T) => {
    if (!canRestore) {
      return;
    }
    const id = record.id;
    if (!id) {
      setListError(new Error('Không tìm thấy mã của mục cần khôi phục.'));
      return;
    }

    setMutatingId(id);
    setListError(null);
    setStatusMessage(null);

    try {
      if (hideConfig.mode === 'patch-field') {
        await apiClient.update<T>(endpoint, id, {
          [hideConfig.field]: hideConfig.activeValue,
        });
      } else if (hideConfig.mode === 'soft-delete' && canUseSoftDelete) {
        if (hideConfig.restoreMode === 'patch-deletedAt') {
          await apiClient.update<T>(endpoint, id, { deletedAt: null });
        } else if (hideConfig.restoreMode === 'resave-dataJson') {
          await apiClient.update<T>(endpoint, id, {
            id,
            dataJson: record.dataJson,
            ...(record.sortOrder !== undefined ? { sortOrder: record.sortOrder } : {}),
          });
        } else {
          return;
        }
      } else {
        return;
      }
      setStatusMessage('Đã khôi phục mục đã chọn.');
      triggerReload();
    } catch (err) {
      setListError(err);
    } finally {
      setMutatingId(null);
    }
  };

  const showActionsColumn = canWrite;

  if (!canWrite && view.type !== 'list') {
    setView({ type: 'list' });
    setStatusMessage('Quyền chỉnh sửa đã thay đổi. Bản đang soạn chưa được lưu.');
  }

  if (canWrite && (view.type === 'create' || view.type === 'edit')) {
    const formTitle =
      view.type === 'create' ? `Tạo mới: ${title}` : `Chỉnh sửa: ${title}`;

    return (
      <section style={{ padding: '16px', textAlign: 'left' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '16px',
            gap: '12px',
          }}
        >
          <div>
            <h2 style={{ margin: 0 }}>{formTitle}</h2>
            {subtitle ? (
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '14px' }}>
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <CmsEntityForm<T>
          key={view.type === 'edit' ? `edit-${view.record.id ?? 'unknown'}` : 'create'}
          mode={view.type}
          fields={fields}
          initialRecord={view.type === 'edit' ? view.record : undefined}
          apiClient={apiClient}
          endpoint={endpoint}
          hideConfig={hideConfig}
          jsonIdSync={jsonIdSync}
          saveRestoresHidden={saveRestoresHidden}
          validateEndpoint={validateEndpoint}
          renderFormExtras={renderFormExtras}
          buildCreatePayload={buildCreatePayload}
          buildUpdatePayload={buildUpdatePayload}
          onDirtyChange={onDirtyChange}
          onSaved={() => {
            onDirtyChange?.(false);
            setStatusMessage('Đã lưu thành công.');
            setView({ type: 'list' });
            triggerReload();
          }}
          onCancel={() => {
            onDirtyChange?.(false);
            setView({ type: 'list' });
          }}
        />
      </section>
    );
  }

  return (
    <section style={{ padding: '16px', textAlign: 'left' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '16px',
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {subtitle ? (
            <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '14px' }}>
              {subtitle}
            </p>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              setStatusMessage(null);
              triggerReload();
            }}
            disabled={loading}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#0f172a',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontWeight: 500,
            }}
          >
            Tải lại
          </button>

          {canWrite ? (
            <button
              type="button"
              onClick={() => {
                setListError(null);
                setStatusMessage(null);
                setView({ type: 'create' });
              }}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Tạo mới
            </button>
          ) : null}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: '12px',
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: '16px',
        }}
      >
        <input
          type="search"
          placeholder="Tìm kiếm..."
          aria-label="Tìm kiếm"
          value={searchQuery}
          onChange={(e) => {
            const nextQuery = e.target.value;
            const willBeSearching = nextQuery.trim().length > 0;
            if (willBeSearching !== isSearching) {
              setLoading(true);
            }
            setConfirmHideId(null);
            setPage(0);
            setSearchQuery(nextQuery);
          }}
          style={{
            flex: '1 1 240px',
            maxWidth: '380px',
            padding: '8px 12px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            fontSize: '14px',
          }}
        />

        {supportsHideFilter ? (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '14px',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => {
                setLoading(true);
                setListError(null);
                setConfirmHideId(null);
                setIncludeDeleted(e.target.checked);
                setPage(0);
              }}
            />
            <span>Hiện mục đã ẩn</span>
          </label>
        ) : null}
      </div>

      {isSearching && searchLimitReached ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 14px',
            marginBottom: '12px',
            borderRadius: '8px',
            border: '1px solid #fde68a',
            backgroundColor: '#fffbeb',
            color: '#92400e',
            fontSize: '13px',
          }}
        >
          Chỉ tìm kiếm trong {SEARCH_FETCH_LIMIT} bản ghi đầu tiên. Kết quả có thể chưa đầy đủ
          nếu dữ liệu nhiều hơn {SEARCH_FETCH_LIMIT} mục.
        </div>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 14px',
            marginBottom: '16px',
            borderRadius: '8px',
            border: '1px solid #86efac',
            backgroundColor: '#f0fdf4',
            color: '#166534',
            fontSize: '14px',
            fontWeight: 500,
          }}
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            aria-label="Đóng thông báo trạng thái"
            onClick={() => setStatusMessage(null)}
            style={{
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid #86efac',
              backgroundColor: '#ffffff',
              color: '#166534',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            Đóng
          </button>
        </div>
      ) : null}

      <ApiErrorBanner error={listError} onDismiss={() => setListError(null)} />

      {loading ? (
        <div style={{ padding: '20px 0', color: '#64748b' }}>Đang tải...</div>
      ) : null}

      <div style={{ overflowX: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '14px',
          }}
        >
          <thead>
            <tr style={{ borderBottom: '2px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
              {columns.map((col) => (
                <th
                  key={col.key}
                  style={{
                    padding: '10px 12px',
                    textAlign: 'left',
                    fontWeight: 600,
                    color: '#334155',
                  }}
                >
                  {col.label}
                </th>
              ))}
              <th
                style={{
                  padding: '10px 12px',
                  textAlign: 'left',
                  fontWeight: 600,
                  color: '#334155',
                }}
              >
                Trạng thái
              </th>
              {showActionsColumn ? (
                <th
                  style={{
                    padding: '10px 12px',
                    textAlign: 'right',
                    fontWeight: 600,
                    color: '#334155',
                  }}
                >
                  Thao tác
                </th>
              ) : null}
            </tr>
          </thead>

          <tbody>
            {visibleItems.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (showActionsColumn ? 2 : 1)}
                  style={{
                    padding: '20px 12px',
                    textAlign: 'center',
                    color: '#64748b',
                    borderBottom: '1px solid #e2e8f0',
                  }}
                >
                  {loading ? 'Đang tải dữ liệu...' : 'Không có dữ liệu.'}
                </td>
              </tr>
            ) : (
              visibleItems.map((row, rowIndex) => {
                const rowId = row.id ?? `row-${rowIndex}`;
                const recordLabel = resolveRecordLabel(row, getRecordLabel);
                const hidden = isRecordHidden(row, hideConfig);
                const isConfirmingHide = row.id != null && confirmHideId === row.id;
                const isMutating = row.id != null && mutatingId === row.id;

                return (
                  <tr key={rowId} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    {columns.map((col) => (
                      <td key={col.key} style={{ padding: '10px 12px', verticalAlign: 'middle' }}>
                        {col.render ? col.render(row) : renderCellValue(row[col.key])}
                      </td>
                    ))}

                    <td style={{ padding: '10px 12px', verticalAlign: 'middle' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 600,
                          backgroundColor: hidden ? '#fee2e2' : '#dcfce7',
                          color: hidden ? '#991b1b' : '#166534',
                        }}
                      >
                        {hidden ? 'Đã ẩn' : 'Hoạt động'}
                      </span>
                    </td>

                    {showActionsColumn ? (
                      <td
                        style={{
                          padding: '10px 12px',
                          verticalAlign: 'middle',
                          textAlign: 'right',
                        }}
                      >
                        {isConfirmingHide ? (
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              border: '1px solid #fecaca',
                              backgroundColor: '#fef2f2',
                            }}
                          >
                            <span style={{ fontSize: '13px', color: '#991b1b', fontWeight: 500 }}>
                              Xác nhận ẩn mục này?
                            </span>
                            <button
                              type="button"
                              aria-label={`Xác nhận ẩn ${recordLabel}`}
                              disabled={isMutating}
                              onClick={() => {
                                void handleConfirmHide(row);
                              }}
                              style={{
                                padding: '4px 10px',
                                borderRadius: '6px',
                                border: 'none',
                                backgroundColor: '#dc2626',
                                color: '#ffffff',
                                cursor: isMutating ? 'not-allowed' : 'pointer',
                                fontSize: '12px',
                                fontWeight: 600,
                              }}
                            >
                              Xác nhận ẩn
                            </button>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => setConfirmHideId(null)}
                              style={{
                                padding: '4px 10px',
                                borderRadius: '6px',
                                border: '1px solid #cbd5e1',
                                backgroundColor: '#ffffff',
                                color: '#0f172a',
                                cursor: isMutating ? 'not-allowed' : 'pointer',
                                fontSize: '12px',
                              }}
                            >
                              Hủy bỏ
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              aria-label={`Sửa ${recordLabel}`}
                              disabled={isMutating}
                              onClick={() => {
                                setListError(null);
                                setStatusMessage(null);
                                setConfirmHideId(null);
                                setView({ type: 'edit', record: row });
                              }}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid #cbd5e1',
                                backgroundColor: '#ffffff',
                                color: '#0f172a',
                                cursor: isMutating ? 'not-allowed' : 'pointer',
                                fontSize: '13px',
                              }}
                            >
                              Sửa
                            </button>

                            {!hidden && hideActionEnabled ? (
                              <button
                                type="button"
                                aria-label={`Ẩn ${recordLabel}`}
                                disabled={isMutating}
                                onClick={() => setConfirmHideId(row.id ?? null)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  border: '1px solid #fca5a5',
                                  backgroundColor: '#fef2f2',
                                  color: '#991b1b',
                                  cursor: isMutating ? 'not-allowed' : 'pointer',
                                  fontSize: '13px',
                                }}
                              >
                                Ẩn
                              </button>
                            ) : null}

                            {hidden && canRestore ? (
                              <button
                                type="button"
                                aria-label={`Khôi phục ${recordLabel}`}
                                disabled={isMutating}
                                onClick={() => {
                                  void handleRestore(row);
                                }}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  border: '1px solid #86efac',
                                  backgroundColor: '#f0fdf4',
                                  color: '#166534',
                                  cursor: isMutating ? 'not-allowed' : 'pointer',
                                  fontSize: '13px',
                                }}
                              >
                                Khôi phục
                              </button>
                            ) : null}
                          </div>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: '16px',
          gap: '12px',
        }}
      >
        <button
          type="button"
          disabled={page === 0 || loading}
          onClick={() => {
            if (!isSearching) {
              setLoading(true);
            }
            setListError(null);
            setConfirmHideId(null);
            setPage((p) => Math.max(0, p - 1));
          }}
          style={{
            padding: '6px 12px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            cursor: page === 0 || loading ? 'not-allowed' : 'pointer',
          }}
        >
          Trang trước
        </button>

        <span style={{ fontSize: '14px', fontWeight: 500 }}>Trang {page + 1}</span>

        <button
          type="button"
          disabled={!hasNextPage || loading}
          onClick={() => {
            if (!isSearching) {
              setLoading(true);
            }
            setListError(null);
            setConfirmHideId(null);
            setPage((p) => p + 1);
          }}
          style={{
            padding: '6px 12px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            cursor: !hasNextPage || loading ? 'not-allowed' : 'pointer',
          }}
        >
          Trang sau
        </button>
      </div>
    </section>
  );
}
