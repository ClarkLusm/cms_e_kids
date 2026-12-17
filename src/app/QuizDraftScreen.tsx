import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CmsApiClient } from '../api/cmsApiClient';
import { CmsApiError } from '../api/apiErrors';
import {
  isObject, QUIZ_STATUSES, type QuizDraft, type QuizDraftApi, type QuizImportPreview, type QuizIssue,
  type QuizStatus, type QuizTransition,
} from '../api/quizDraftApi';
import { bindQuizPackage, readQuizPackage, type QuizBindingSummary } from './quizAuthoringPackage';

const PAGE_SIZE = 20;
const MAX_VISIBLE_ISSUES = 30;
const STATUS_LABELS: Record<QuizStatus, string> = {
  draft: 'Bản nháp', in_review: 'Chờ duyệt', approved: 'Đã duyệt', published: 'Đã xuất bản',
};
const ACTION_LABELS: Record<QuizTransition, string> = {
  submit: 'Gửi duyệt', return: 'Trả về bản nháp', approve: 'Duyệt bản nháp', publish: 'Xuất bản',
};
const TYPES = [
  'single_choice', 'picture_match', 'listen_tap', 'memory_flip', 'story_builder',
  'letter_scramble', 'fill_blank', 'speak_word', 'sort_bucket', 'word_pop',
  'story_fill_blank', 'tap_sound',
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Không thể xử lý yêu cầu.';
}

function isUncertainWrite(error: unknown): boolean {
  return error instanceof CmsApiError && (error.status === 0 || error.status >= 500 ||
    (error.status >= 200 && error.status < 300));
}

function IssueList({ issues }: { issues: QuizIssue[] }) {
  return issues.length ? (
    <ul className="cms-quiz-issues">
      {issues.slice(0, MAX_VISIBLE_ISSUES).map((issue, index) => (
        <li key={index}>
          {issue.severity === 'error' ? 'Lỗi' : 'Cần bổ sung'}
          {issue.row !== undefined ? ` · Dòng ${issue.row}` : ''}
          {issue.path ? <> · <code>{issue.path}</code></> : null}: {issue.message}
        </li>
      ))}
      {issues.length > MAX_VISIBLE_ISSUES ? <li>Còn {issues.length - MAX_VISIBLE_ISSUES} mục khác trong phản hồi.</li> : null}
    </ul>
  ) : null;
}

function QuizImportPanel({ api, enabled, onChange, onImported }: {
  api: QuizDraftApi;
  enabled: boolean;
  onChange: (dirty: boolean) => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [mappings, setMappings] = useState<Partial<Record<'art' | 'audio' | 'lessons', File>>>({});
  const [checked, setChecked] = useState<{ source: Record<string, unknown>; preview: QuizImportPreview;
    bound: QuizBindingSummary } | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const locked = useRef(false);
  const lastAttempt = useRef<{ fingerprint: string; key: string } | null>(null);

  const hasMappings = Boolean(mappings.art || mappings.audio || mappings.lessons);
  useEffect(() => { onChange(Boolean(file) || Boolean(busy) || hasMappings); }, [file, busy, hasMappings, onChange]);
  useEffect(() => () => { onChange(false); }, [onChange]);

  async function inspect(event: FormEvent) {
    event.preventDefault();
    if (!file || !enabled || locked.current) return;
    locked.current = true;
    setBusy('preview');
    setChecked(null);
    setError('');
    setNotice('');
    try {
      const { source, bound } = await bindQuizPackage(await readQuizPackage(file), mappings);
      const preview = await api.preview(source);
      if (!Array.isArray(source.questions) || preview.total !== source.questions.length) {
        throw new Error('Kết quả kiểm tra không khớp số câu trong tệp.');
      }
      setChecked({ source, preview, bound });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      locked.current = false;
    }
  }

  async function save() {
    if (!checked || !enabled || checked.preview.errorCount > 0 || locked.current) return;
    locked.current = true;
    setBusy('import');
    setError('');
    setNotice('');
    try {
      const { fingerprint } = checked.preview;
      if (lastAttempt.current?.fingerprint !== fingerprint) {
        // Used only for retrying this exact server-validated package.
        lastAttempt.current = { fingerprint, key: crypto.randomUUID() };
      }
      const result = await api.import(checked.source, fingerprint, lastAttempt.current.key);
      if (result.createdCount !== checked.preview.total) {
        throw new Error('Số bản nháp máy chủ báo đã tạo không khớp. Tải lại danh sách để xác minh.');
      }
      setNotice(`Đã nhập ${result.createdCount} bản nháp. Chưa xuất bản câu nào.`);
      formRef.current?.reset();
      setFile(null);
      setMappings({});
      setChecked(null);
      onImported();
    } catch (err) {
      setError(isUncertainWrite(err)
        ? 'Chưa xác nhận được kết quả nhập. Tải lại danh sách, hoặc thử lại trên chính tệp này để không gửi thành lô mới.'
        : errorMessage(err));
    } finally {
      setBusy(null);
      locked.current = false;
    }
  }

  return (
    <section className="cms-quiz-panel" aria-label="Nhập quiz nháp">
      <h3>Nhập quiz nháp</h3>
      <p>Chọn gói JSON đã soạn, tối đa 1.000 câu hoặc 2 MiB. Nếu đã có URL hoặc mã bài học, gắn ánh xạ trước khi nhập.</p>
      <p>Chỉ tạo bản nháp. Nhập lại mã đã có không ghi đè; mở bản nháp để sửa.</p>
      <form ref={formRef} onSubmit={(event) => { void inspect(event); }}>
        <label className="cms-field">
          <span>Tệp JSON quiz</span>
          <input type="file" className="cms-input" accept=".json,application/json"
            disabled={!enabled || Boolean(busy)}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setChecked(null);
              setError('');
              setNotice('');
            }} />
        </label>
        <details className="cms-quiz-mappings">
          <summary>Gắn hàng loạt URL và bài học (không bắt buộc)</summary>
          <p>Chọn tệp ánh xạ đã có. Mục trống vẫn ở bản nháp để bổ sung. Không tải ảnh hay âm thanh lên từ đây.</p>
          {([
            ['art', 'Tệp ánh xạ ảnh'],
            ['audio', 'Tệp ánh xạ âm thanh'],
            ['lessons', 'Tệp ánh xạ bài học'],
          ] as const).map(([kind, label]) => (
            <label key={kind} className="cms-field">{label}
              <input type="file" className="cms-input" accept=".json,application/json"
                disabled={!enabled || Boolean(busy)} onChange={(event) => {
                  const mappingFile = event.target.files?.[0];
                  setMappings((previous) => ({ ...previous, [kind]: mappingFile }));
                  setChecked(null);
                  setError('');
                  setNotice('');
                }} />
            </label>
          ))}
        </details>
        <div className="cms-quiz-actions">
          <button type="submit" className="cms-btn-secondary" disabled={!file || !enabled || Boolean(busy)}>
            {busy === 'preview' ? 'Đang kiểm tra…' : 'Kiểm tra tệp'}
          </button>
          {file || hasMappings ? (
            <button type="button" className="cms-btn-secondary" disabled={Boolean(busy)} onClick={() => {
              formRef.current?.reset();
              setFile(null);
              setMappings({});
              setChecked(null);
              setError('');
            }}>Bỏ các tệp</button>
          ) : null}
        </div>
      </form>
      {checked ? (
        <div>
          <p role="status">{checked.preview.total} câu · {checked.preview.errorCount} lỗi · {checked.preview.warningCount} mục cần bổ sung</p>
          {hasMappings ? <p>Đã gắn {checked.bound.imageRefs} vị trí ảnh, {checked.bound.audioRefs} vị trí âm thanh
            và {checked.bound.lessonRows} câu vào bài học đã chọn.</p> : null}
          <IssueList issues={checked.preview.issues} />
          <p>{checked.preview.errorCount > 0 ? 'Sửa lỗi trong tệp trước khi nhập.' :
            'Có thể nhập nháp khi chưa gắn đủ bài học, ảnh hoặc âm thanh. Cần bổ sung trước khi gửi duyệt.'}</p>
          <button type="button" className="cms-btn-primary" onClick={() => { void save(); }}
            disabled={!enabled || Boolean(busy) || checked.preview.errorCount > 0}>
            {busy === 'import' ? 'Đang nhập…' : 'Nhập bản nháp'}
          </button>
        </div>
      ) : null}
      {error ? <p className="cms-alert-error" role="alert">{error}</p> : null}
      {notice ? <p className="cms-alert-success" role="status">{notice}</p> : null}
    </section>
  );
}

interface QuizDraftForm {
  lessonId: string;
  prompt: string;
  quizType: string;
  sortOrder: string;
  json: string;
}

function fromRecord(draft: QuizDraft): QuizDraftForm {
  return { lessonId: draft.lessonId ?? '', prompt: draft.prompt, quizType: draft.quizType,
    sortOrder: String(draft.sortOrder), json: JSON.stringify(draft.content, null, 2) };
}

function QuizEditor({ apiClient, api, draft, enabled, canWrite, canReview, canPublish, canReadLessons, onChange,
  onSaved, onClose }: {
  apiClient: CmsApiClient; api: QuizDraftApi; draft: QuizDraft; enabled: boolean;
  canWrite: boolean; canReview: boolean; canPublish: boolean; canReadLessons: boolean;
  onChange: (dirty: boolean) => void; onSaved: (updated: QuizDraft) => void; onClose: () => void;
}) {
  const [form, setForm] = useState(() => fromRecord(draft));
  const [lessons, setLessons] = useState<{ id: string; title: string }[]>([]);
  const [lessonNotice, setLessonNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [requiresReload, setRequiresReload] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<'publish' | 'return' | 'close' | 'reload' | null>(null);
  const [note, setNote] = useState('');
  const locked = useRef(false);
  const lessonsId = useId();
  const original = fromRecord(draft);
  const dirty = JSON.stringify(form) !== JSON.stringify(original);
  const canEdit = canWrite && (draft.status === 'draft' || draft.status === 'approved');
  const missing = !draft.lessonId || (draft.issues?.length ?? 0) > 0;
  const allow = enabled && !busy && !requiresReload && !confirm;
  const staleText = 'Chưa xác nhận được bản đã lưu hoặc người khác đã thay đổi câu hỏi. Tải bản mới để đối chiếu trước khi thử lại.';

  useEffect(() => { onChange(dirty || busy || Boolean(confirm)); }, [dirty, busy, confirm, onChange]);
  useEffect(() => () => { onChange(false); }, [onChange]);

  useEffect(() => {
    if (!enabled || !canEdit || !canReadLessons) return undefined;
    let current = true;
    void apiClient.list('/lessons', { limit: 100, offset: 0 }).then(
      (records) => {
        if (!current) return;
        setLessons(records.filter((row): row is Record<string, unknown> & { id: string } => typeof row.id === 'string')
          .map((row) => ({ id: row.id, title: String(row.titleVi ?? row.titleEn ?? row.id) })));
        setLessonNotice('');
      },
      () => {
        if (!current) return;
        setLessons([]);
        setLessonNotice('Không tải được danh sách bài học. Có thể nhập mã bài học hiện có.');
      },
    );
    return () => { current = false; };
  }, [apiClient, enabled, canEdit, canReadLessons]);

  function apply(updated: QuizDraft) {
    setForm(fromRecord(updated));
    setRequiresReload(false);
    setConfirm(null);
    setNote('');
    onSaved(updated);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!allow || !dirty || !canEdit || locked.current) return;
    let content: unknown;
    try {
      content = JSON.parse(form.json);
      if (!isObject(content)) throw new Error('Nội dung phải là một đối tượng JSON.');
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Nội dung chưa phải JSON hợp lệ.' : errorMessage(err));
      return;
    }
    const sortOrder = Number(form.sortOrder);
    if (!form.sortOrder.trim() || !Number.isSafeInteger(sortOrder) || sortOrder < 0) {
      setError('Thứ tự phải là số nguyên không âm.');
      return;
    }
    await update(async () => {
      const updated = await api.edit(draft.id, {
        expectedRevision: draft.revision, lessonId: form.lessonId.trim() || null,
        quizType: form.quizType, prompt: form.prompt.trim(), sortOrder, content,
      });
      apply(updated);
      setNotice(draft.status === 'approved' ? 'Đã lưu và đưa về bản nháp; cần duyệt lại.' : 'Đã lưu bản nháp.');
    });
  }

  async function update(work: () => Promise<void>) {
    if (locked.current || !enabled) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (err) {
      if (isUncertainWrite(err) || (err instanceof CmsApiError && err.kind === 'conflict')) {
        setRequiresReload(true);
        setConfirm(null);
        setError(staleText);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function transition(action: QuizTransition, reason?: string) {
    const valid =
      (action === 'submit' && canWrite && draft.status === 'draft' && !missing) ||
      (action === 'return' && canReview && draft.status === 'in_review' && Boolean(reason)) ||
      (action === 'approve' && canReview && draft.status === 'in_review' && !missing) ||
      (action === 'publish' && canPublish && draft.status === 'approved' && !missing && confirm === 'publish');
    if (!valid || dirty || requiresReload || busy || !enabled) return;
    await update(async () => {
      const record = await api.transition(draft.id, action, draft.revision, reason);
      apply(record);
      setNotice({
        submit: 'Đã gửi câu hỏi để duyệt.', return: 'Đã trả về để chỉnh sửa.',
        approve: 'Đã duyệt. Câu hỏi chưa được xuất bản.',
        publish: 'Đã xuất bản câu hỏi mới.',
      }[action]);
    });
  }

  return (
    <section className="cms-quiz-panel" aria-label="Chi tiết quiz">
      <header className="cms-quiz-heading">
        <div>
          <h3>{draft.prompt || draft.draftKey}</h3>
          <p>{STATUS_LABELS[draft.status]} · Phiên bản {draft.revision} · <code>{draft.draftKey}</code></p>
        </div>
        <button className="cms-btn-secondary" type="button" disabled={busy || Boolean(confirm)} onClick={() => {
          if (dirty) setConfirm('close');
          else onClose();
        }}>Đóng chi tiết</button>
      </header>
      {draft.reviewNote ? <p className="cms-alert-warning">Ghi chú duyệt: {draft.reviewNote}</p> : null}
      {draft.publishedQuizId ? <p>Mã câu đã xuất bản: <code>{draft.publishedQuizId}</code></p> : null}
      {draft.status === 'approved' && canEdit ?
        <p className="cms-alert-warning">Nếu lưu chỉnh sửa, câu hỏi sẽ quay về bản nháp và cần duyệt lại.</p> : null}
      {draft.status === 'in_review' && canWrite && !canReview ?
        <p>Chờ người duyệt trả về bản nháp trước khi sửa.</p> : null}
      {missing && draft.status !== 'published' ? (
        <div className="cms-alert-warning">
          {!draft.lessonId ? <p>Chưa gắn bài học hiện có.</p> : null}
          <IssueList issues={draft.issues ?? []} />
          <p>Bổ sung các mục này trước khi gửi duyệt, duyệt hoặc xuất bản.</p>
        </div>
      ) : null}
      <form className="cms-quiz-edit" onSubmit={(event) => { void save(event); }}>
        <fieldset disabled={!allow || !canEdit}>
          <legend>Thông tin câu hỏi</legend>
          <p>Mã nhóm trong tệp: <code>{draft.lessonKey || '—'}</code>. Mã này không thay thế mã bài học.</p>
          <label className="cms-field">Bài học hiện có (mã)
            <input className="cms-input" value={form.lessonId} list={lessons.length ? lessonsId : undefined}
              onChange={(event) => setForm({ ...form, lessonId: event.target.value })} />
          </label>
          {lessons.length ? (
            <datalist id={lessonsId}>{lessons.map(({ id, title }) => <option key={id} value={id} label={title} />)}</datalist>
          ) : null}
          {lessonNotice ? <p role="status">{lessonNotice}</p> : null}
          <label className="cms-field">Loại quiz
            <select className="cms-input" value={form.quizType}
              onChange={(event) => setForm({ ...form, quizType: event.target.value })}>
              {!TYPES.includes(form.quizType) ? <option value={form.quizType}>{form.quizType}</option> : null}
              {TYPES.map((kind) => <option value={kind} key={kind}>{kind}</option>)}
            </select>
          </label>
          <label className="cms-field">Câu hỏi
            <input className="cms-input" value={form.prompt} dir="auto"
              onChange={(event) => setForm({ ...form, prompt: event.target.value })} />
          </label>
          <label className="cms-field">Thứ tự
            <input className="cms-input" type="number" step="1" min="0" value={form.sortOrder}
              onChange={(event) => setForm({ ...form, sortOrder: event.target.value })} />
          </label>
          <label className="cms-field">Nội dung JSON
            <textarea className="cms-input cms-quiz-json" rows={12} value={form.json} spellCheck={false}
              onChange={(event) => setForm({ ...form, json: event.target.value })} />
          </label>
          <p>Thay mã <code>$asset</code> và <code>$audio</code> chưa gắn bằng URL HTTPS thực. Giữ nguyên mã và thứ tự đáp án trừ khi chủ động sửa nội dung.</p>
          {canEdit ? <button type="submit" className="cms-btn-primary" disabled={!dirty}>Lưu bản nháp</button> : null}
        </fieldset>
      </form>
      {dirty ? <p role="status">Có thay đổi chưa lưu. Lưu trước khi chuyển trạng thái.</p> : null}
      {error ? <p className="cms-alert-error" role="alert">{error}</p> : null}
      {notice ? <p className="cms-alert-success" role="status">{notice}</p> : null}
      <div className="cms-quiz-actions">
        {requiresReload ? (
          <button type="button" className="cms-btn-secondary" disabled={busy || !enabled || Boolean(confirm)}
            onClick={() => setConfirm('reload')}>Tải bản mới</button>
        ) : null}
        {draft.status === 'draft' && canWrite ? (
          <button type="button" className="cms-btn-primary" disabled={!allow || dirty || missing}
            onClick={() => { void transition('submit'); }}>{ACTION_LABELS.submit}</button>
        ) : null}
        {draft.status === 'in_review' && canReview ? (
          <>
            <button type="button" className="cms-btn-secondary" disabled={!allow || dirty}
              onClick={() => setConfirm('return')}>{ACTION_LABELS.return}</button>
            <button type="button" className="cms-btn-primary" disabled={!allow || dirty || missing}
              onClick={() => { void transition('approve'); }}>{ACTION_LABELS.approve}</button>
          </>
        ) : null}
        {draft.status === 'approved' && canPublish ? (
          <button type="button" className="cms-btn-primary" disabled={!allow || dirty || missing}
            onClick={() => setConfirm('publish')}>{ACTION_LABELS.publish}</button>
        ) : null}
      </div>
      {confirm ? (
        <section className="cms-alert-warning cms-quiz-confirm" aria-label="Xác nhận thao tác">
          {confirm === 'publish' ? (
            <>
              <p>Xuất bản câu hỏi mới này vào bài đã chọn? Không thay thế câu hỏi đang dùng.</p>
              <button type="button" className="cms-btn-primary" disabled={busy || !enabled}
                onClick={() => { void transition('publish'); }}>Xác nhận xuất bản</button>
            </>
          ) : confirm === 'return' ? (
            <>
              <label className="cms-field">Lý do trả về
                <textarea className="cms-input" value={note} maxLength={500}
                  onChange={(event) => setNote(event.target.value)} disabled={busy} />
              </label>
              <button type="button" className="cms-btn-primary" disabled={busy || !enabled || !note.trim()}
                onClick={() => { void transition('return', note.trim()); }}>Xác nhận trả về</button>
            </>
          ) : confirm === 'reload' ? (
            <>
              <p>Tải bản mới nhất từ máy chủ. Những chỉnh sửa chưa lưu trên màn này sẽ mất.</p>
              <button type="button" className="cms-btn-primary" disabled={busy || !enabled}
                onClick={() => { void update(async () => { apply(await api.get(draft.id)); }); }}>Xác nhận tải lại</button>
            </>
          ) : (
            <>
              <p>Đóng và bỏ những thay đổi chưa lưu của câu hỏi?</p>
              <button type="button" className="cms-btn-primary" onClick={onClose}>Bỏ thay đổi và đóng</button>
            </>
          )}
          <button type="button" className="cms-btn-secondary" disabled={busy}
            onClick={() => { setConfirm(null); setNote(''); }}>Hủy</button>
        </section>
      ) : null}
    </section>
  );
}

interface QuizDraftScreenProps {
  apiClient: CmsApiClient;
  canRead: boolean;
  canWrite: boolean;
  canReview: boolean;
  canPublish: boolean;
  canReadLessons: boolean;
  authenticated: boolean;
  onDirtyChange: (dirty: boolean) => void;
}

export function QuizDraftScreen({ apiClient, canRead, canWrite, canReview, canPublish, canReadLessons,
  authenticated, onDirtyChange }: QuizDraftScreenProps) {
  const api = apiClient.quizDrafts;
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<QuizStatus | ''>('');
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<{ page: number; data: QuizDraft[]; total: number } | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<QuizDraft | null>(null);
  const [pending, setPending] = useState(false);
  const [selectedError, setSelectedError] = useState('');
  const [importDirty, setImportDirty] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const selectedSequence = useRef(0);
  const pageCount = Math.max(1, Math.ceil((list?.total ?? 0) / PAGE_SIZE));

  useEffect(() => { onDirtyChange(importDirty || editDirty); }, [onDirtyChange, importDirty, editDirty]);

  useEffect(() => {
    return () => { selectedSequence.current += 1; };
  }, []);

  useEffect(() => {
    if (!api || !canRead || !authenticated) return undefined;
    let current = true;
    void api.list(page, PAGE_SIZE, filter || undefined).then((result) => {
      if (!current) return;
      const lastPage = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
      else setList({ ...result, page });
      setError('');
    }, (err) => {
      if (!current) return;
      setList(null);
      setError(errorMessage(err));
    });
    return () => { current = false; };
  }, [api, page, filter, refresh, canRead, authenticated]);

  function reloadList(newPage = page) {
    setError('');
    setList(null);
    setPage(newPage);
    setRefresh((n) => n + 1);
  }

  async function view(id: string) {
    if (!api || !canRead || !authenticated || pending || selected) return;
    const sequence = ++selectedSequence.current;
    setPending(true);
    setSelectedError('');
    try {
      const draft = await api.get(id);
      if (sequence === selectedSequence.current) setSelected(draft);
    } catch (err) {
      if (sequence === selectedSequence.current) setSelectedError(errorMessage(err));
    } finally {
      if (sequence === selectedSequence.current) setPending(false);
    }
  }

  const visibleRows = list?.page === page ? list.data : null;
  return (
    <section className="cms-quiz" aria-labelledby="cms-quiz-title">
      <h2 id="cms-quiz-title">Quiz</h2>
      <p>Nhập nháp → sửa và gửi duyệt → duyệt → xuất bản.</p>
      {!api ? <p className="cms-alert-error" role="alert">Kết nối hiện tại không hỗ trợ quản lý quiz.</p> : null}
      {api && canWrite ? (
        <QuizImportPanel api={api} enabled={authenticated} onChange={setImportDirty} onImported={() => { setFilter('draft'); reloadList(1); }} />
      ) : null}
      {api && !canRead ? <p>Cần quyền xem quiz để mở và xử lý bản nháp.</p> : null}
      {api && canRead ? (
        <section className="cms-quiz-panel" aria-label="Danh sách quiz">
          <div className="cms-quiz-heading">
            <h3>Danh sách quiz</h3>
            <button type="button" className="cms-btn-secondary" disabled={!authenticated || pending}
              onClick={() => reloadList()}>Tải lại danh sách</button>
          </div>
          <label className="cms-field">Lọc theo trạng thái
            <select className="cms-input" value={filter} disabled={!authenticated || pending || Boolean(selected)}
              onChange={(event) => {
                const next = QUIZ_STATUSES.find((state) => state === event.target.value) ?? '';
                setFilter(next);
                reloadList(1);
              }}>
              <option value="">Tất cả</option>
              {QUIZ_STATUSES.map((state) => <option key={state} value={state}>{STATUS_LABELS[state]}</option>)}
            </select>
          </label>
          {error ? <p className="cms-alert-error" role="alert">{error}</p> : null}
          {!visibleRows && !error ? <p role="status">Đang tải danh sách…</p> : null}
          {visibleRows && !visibleRows.length ? <p>Chưa có câu hỏi nào trên trang này.</p> : null}
          {visibleRows?.length ? (
            <div className="cms-quiz-table">
              <table>
                <thead><tr><th scope="col">Câu hỏi</th><th scope="col">Loại quiz</th><th scope="col">Trạng thái</th><th scope="col">Chi tiết</th></tr></thead>
                <tbody>{visibleRows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">{row.prompt || row.draftKey}</th>
                    <td>{row.quizType}</td><td>{STATUS_LABELS[row.status]}</td>
                    <td><button type="button" className="cms-btn-secondary" disabled={!authenticated || pending || Boolean(selected)}
                      aria-label={`Mở ${row.draftKey}`} onClick={() => { void view(row.id); }}>Mở</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : null}
          {list ? (
            <div className="cms-quiz-actions">
              <button type="button" className="cms-btn-secondary" disabled={!authenticated || page <= 1 || pending || Boolean(selected)}
                onClick={() => reloadList(page - 1)}>Trang trước</button>
              <span role="status">Trang {page}/{pageCount} · {list.total} câu</span>
              <button type="button" className="cms-btn-secondary" disabled={!authenticated || page >= pageCount || pending || Boolean(selected)}
                onClick={() => reloadList(page + 1)}>Trang sau</button>
            </div>
          ) : null}
          {pending ? <p role="status">Đang tải chi tiết…</p> : null}
          {selectedError ? <p role="alert" className="cms-alert-error">{selectedError}</p> : null}
        </section>
      ) : null}
      {api && canRead && selected ? (
        <QuizEditor apiClient={apiClient} api={api} draft={selected} enabled={authenticated}
          canWrite={canWrite} canReview={canReview} canPublish={canPublish} canReadLessons={canReadLessons}
          onChange={setEditDirty} onSaved={(updated) => {
            setSelected(updated);
            reloadList();
          }} onClose={() => { setSelected(null); setEditDirty(false); }} />
      ) : null}
    </section>
  );
}
