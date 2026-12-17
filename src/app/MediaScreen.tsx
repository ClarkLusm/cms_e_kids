import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { isCmsMediaRecord, type CmsApiClient, type CmsMediaRecord } from '../api/cmsApiClient';
import { AuthRequiredError } from '../api/apiErrors';
import { isCmsApiErrorShape } from '../crud/crudUtils';
import { ApiErrorBanner } from '../components/ApiErrorBanner';

interface MediaScreenProps {
  apiClient: CmsApiClient;
  canRead: boolean;
  canUpload: boolean;
  authenticated: boolean;
  onDirtyChange: (dirty: boolean) => void;
}
const PAGE_SIZE = 20;
const MAX_OFFSET = 100_000;
const TEXT = {
  ambiguous: 'Chưa xác nhận được kết quả tải lên. Tệp có thể đã được lưu. Kiểm tra thư viện trước khi gửi lại.',
  invalid: 'Chọn một tệp ảnh hoặc âm thanh không rỗng.',
  scope: 'Chỉ tải lên học liệu được phép công khai. Không tải ảnh, giọng nói hoặc thông tin cá nhân của trẻ em hay người dùng.',
};
type MediaFilter = '' | 'image' | 'audio';
const rejected = (error: unknown) => error instanceof AuthRequiredError ||
  (isCmsApiErrorShape(error) && [400, 401, 403, 404, 405, 413, 415, 422, 429].includes(error.status));
const mediaTypeLabel = (type: string) => type === 'image' ? 'Ảnh' : type === 'audio' ? 'Âm thanh' : type === 'video' ? 'Video' : 'Tệp';
const isUsableFile = (file: File | null): file is File => Boolean(file && file.size > 0 && /^(?:image|audio)\/.+/i.test(file.type));

function MediaId({ id }: { id: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(id);
      setMessage('Đã sao chép mã media.');
    } catch {
      setMessage('Không thể sao chép tự động. Hãy chọn và sao chép mã bên cạnh.');
    }
  }
  return <div style={{ overflowWrap: 'anywhere' }}>
    <code>{id}</code>{' '}
    <button type="button" className="cms-btn-secondary" aria-label={`Sao chép mã ${id}`} onClick={() => { void copy(); }}>Sao chép mã</button>
    {message && <p role="status">{message}</p>}
  </div>;
}

export function MediaScreen({ apiClient, canRead, canUpload, authenticated, onDirtyChange }: MediaScreenProps) {
  const key = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const epoch = useRef(0);
  const [previousCanUpload, setPreviousCanUpload] = useState(canUpload);
  const [filter, setFilter] = useState<MediaFilter>('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const query = useMemo(() => ({ apiClient, authenticated, canRead, filter, offset, revision }),
    [apiClient, authenticated, canRead, filter, offset, revision]);
  const [loaded, setLoaded] = useState<{ query: typeof query; rows: CmsMediaRecord[]; hasNext: boolean; error: unknown } | null>(null);
  const current = loaded?.query === query ? loaded : null;
  const rows = current?.rows ?? [];
  const hasNext = current?.hasNext ?? false;
  const listError = current?.error ?? null;
  const loading = canRead && authenticated && current === null;
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState('');
  const [fileError, setFileError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [receipt, setReceipt] = useState<CmsMediaRecord | null>(null);

  if (previousCanUpload !== canUpload) {
    setPreviousCanUpload(canUpload);
    setFile(null);
    setAlt('');
    setFileError('');
    setUploadError(null);
    setReceipt(null);
  }

  // A receipt started with another capability must not appear if permission is later regranted.
  useLayoutEffect(() => () => { epoch.current += 1; }, [canUpload]);

  const dirty = canUpload && (file !== null || alt.trim() !== '');
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!query.canRead || !query.authenticated) return;
    let active = true;
    void query.apiClient.list('/media', { type: query.filter || undefined, limit: PAGE_SIZE + 1, offset: query.offset })
      .then((data) => {
        if (!Array.isArray(data) || !data.every(isCmsMediaRecord)) throw new Error('Danh sách media trả về không đúng định dạng.');
        if (active) setLoaded({ query, rows: data.slice(0, PAGE_SIZE), hasNext: data.length > PAGE_SIZE, error: null });
      })
      .catch((error: unknown) => {
        if (active) setLoaded({ query, rows: [], hasNext: false, error });
      });
    return () => { active = false; };
  }, [query]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canUpload || !authenticated || !apiClient.uploadMedia || pending.current) return;
    if (!isUsableFile(file)) {
      setFileError(TEXT.invalid);
      fileRef.current?.focus();
      return;
    }
    pending.current = true;
    const permissionAtStart = epoch.current;
    setUploading(true);
    setFileError('');
    setUploadError(null);
    setReceipt(null);
    try {
      const row = await apiClient.uploadMedia(file, alt);
      if (permissionAtStart !== epoch.current) return;
      if (!isCmsMediaRecord(row)) throw new Error('Máy chủ chưa trả về mã media hợp lệ.');
      setReceipt(row);
      setFile(null);
      setAlt('');
      if (fileRef.current) fileRef.current.value = '';
      setOffset(0);
      setRevision((value) => value + 1);
    } catch (error) {
      if (permissionAtStart === epoch.current) setUploadError(error);
    } finally {
      pending.current = false;
      setUploading(false);
    }
  }

  return <section>
    <h2>Thư viện media</h2>
    {canUpload && <form onSubmit={(event) => { void submit(event); }} style={{ display: 'grid', gap: 8 }}>
      <h3>Tải ảnh hoặc âm thanh</h3>
      <p id={`${key}-scope`}>{TEXT.scope}</p>
      <label htmlFor={`${key}-file`}>Tệp ảnh hoặc âm thanh</label>
      <input
        ref={fileRef} id={`${key}-file`} type="file" accept="image/*,audio/*"
        disabled={!authenticated || uploading || !apiClient.uploadMedia}
        aria-describedby={fileError ? `${key}-scope ${key}-invalid` : `${key}-scope`}
        aria-invalid={Boolean(fileError)}
        onChange={(event) => {
          const selected = event.target.files?.[0] ?? null;
          setReceipt(null);
          setUploadError(null);
          setFile(selected);
          setFileError(selected && !isUsableFile(selected) ? TEXT.invalid : '');
        }}
      />
      {fileError && <p id={`${key}-invalid`} role="alert">{fileError}</p>}
      <label htmlFor={`${key}-alt`}>Mô tả thay thế (không bắt buộc)</label>
      <input id={`${key}-alt`} value={alt} disabled={!authenticated || uploading || !apiClient.uploadMedia} onChange={(e) => { setReceipt(null); setUploadError(null); setAlt(e.target.value); }} />
      <div><button type="submit" className="cms-btn-primary" disabled={!authenticated || uploading || !apiClient.uploadMedia}>Tải lên</button></div>
      {!apiClient.uploadMedia && <p>Chưa có kết nối hỗ trợ tải tệp.</p>}
      {uploading && <p role="status">Đang tải lên. Nếu chuyển mục, yêu cầu đã gửi có thể vẫn hoàn tất.</p>}
      {uploadError != null && (rejected(uploadError) ? <ApiErrorBanner error={uploadError} /> :
        <p role="alert">{canRead ? TEXT.ambiguous : 'Chưa xác nhận được kết quả tải lên. Tệp có thể đã được lưu. Nhờ người có quyền xem kiểm tra thư viện trước khi gửi lại.'}</p>)}
      {receipt && <section aria-label="Tệp vừa tải lên"><p role="status">Đã tải lên.</p><MediaId id={receipt.id} /></section>}
    </form>}

    {canRead && authenticated && <section aria-label="Danh sách media" aria-busy={loading}>
      <h3>Danh sách tệp</h3>
      <label htmlFor={`${key}-filter`}>Loại tệp</label>{' '}
      <select id={`${key}-filter`} value={filter} onChange={(event) => {
        setFilter(event.target.value as MediaFilter);
        setOffset(0);
      }}>
        <option value="">Tất cả</option><option value="image">Ảnh</option><option value="audio">Âm thanh</option>
      </select>{' '}
      <button type="button" className="cms-btn-secondary" onClick={() => setRevision((value) => value + 1)}>Tải lại danh sách</button>
      {loading && <p role="status">Đang tải danh sách…</p>}
      {listError != null && <ApiErrorBanner error={listError} />}
      {!loading && listError == null && rows.length === 0 && <p>Không có tệp nào trên trang này.</p>}
      <ul>
        {rows.map((row) => <li key={row.id}>
          <strong>{typeof row.originalName === 'string' && row.originalName.trim() ? row.originalName : 'Tệp không có tên'}</strong>
          {' · '}{mediaTypeLabel(row.type)}
          {typeof row.sizeBytes === 'number' && row.sizeBytes >= 0 && <>{' · '}{new Intl.NumberFormat('vi-VN').format(row.sizeBytes)} byte</>}
          {typeof row.altText === 'string' && row.altText && <p>{row.altText}</p>}
          <MediaId id={row.id} />
        </li>)}
      </ul>
      {(offset > 0 || hasNext) && <nav aria-label="Phân trang media">
        <button type="button" className="cms-btn-secondary" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Trang trước</button>
        {' '}<span>Trang {offset / PAGE_SIZE + 1}</span>{' '}
        <button type="button" className="cms-btn-secondary" disabled={loading || !hasNext || offset >= MAX_OFFSET} onClick={() => setOffset(offset + PAGE_SIZE)}>Trang sau</button>
      </nav>}
    </section>}
  </section>;
}
