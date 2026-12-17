import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { createCmsApiClient } from '../../api/cmsApiClient';
import type { QuizDraft } from '../../api/quizDraftApi';
import type { AdminAuthClient } from '../../auth/adminAuthClient';
import { bindQuizPackage, MAX_QUIZ_FILE_BYTES, readQuizPackage } from '../quizAuthoringPackage';

const BASE = 'http://localhost:3000/api';
const ENDPOINT = '/api/admin/quiz-drafts';
const quiz: QuizDraft = {
  id: 'stored-1', draftKey: 'color-1', lessonKey: 'colors', lessonId: null, quizType: 'single_choice',
  prompt: 'What color is it?', content: { choices: [{ image_url: { $asset: 'red-cup' } }], correct_index: 0 },
  sortOrder: 1, revision: 1, status: 'draft',
};
const sourceRow = {
  draft_key: quiz.draftKey, lesson_key: quiz.lessonKey, quiz_type: quiz.quizType,
  prompt: quiz.prompt, sort_order: quiz.sortOrder, content: quiz.content,
};
const source = {
  schema_version: 'e-kids.quiz-authoring.v1', release_status: 'offline_authoring',
  runtime_auto_import: false, questions: [sourceRow],
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const preview = (overrides: Record<string, unknown> = {}) => json({
  fingerprint: 'preview-fingerprint', total: 1, errorCount: 0, warningCount: 1,
  issues: [{ row: 1, path: 'content.choices[0].image_url', message: 'Thiếu URL ảnh.', severity: 'warning' }],
  ...overrides,
});
const page = (data: unknown[] = [quiz], total = data.length) => json({ data, total });

function mount(permissions: string[], reply: (url: URL, init: RequestInit) => Response | Promise<Response>, refreshed = permissions) {
  const identity = (p: string[], bearer: string) => ({
    accessToken: bearer,
    admin: { id: 'editor-fixture', email: 'editor@example.test', roles: [], permissions: p },
  });
  const authClient: AdminAuthClient = {
    refresh: vi.fn().mockResolvedValueOnce(identity(permissions, 'login-first')).mockResolvedValue(identity(refreshed, 'login-next')),
    login: vi.fn(), logout: vi.fn(),
  };
  const fetchMock = vi.fn<typeof fetch>((url, init = {}) => Promise.resolve(reply(new URL(String(url)), init)));
  vi.stubGlobal('fetch', fetchMock);
  render(<App authClient={authClient} apiBaseUrl={BASE} />);
  return { user: userEvent.setup(), fetchMock, authClient };
}

function writes(fetchMock: ReturnType<typeof mount>['fetchMock']) {
  return fetchMock.mock.calls.filter(([, init]) => ['POST', 'PATCH'].includes(init?.method ?? ''))
    .map(([url, init]) => ({ path: new URL(String(url)).pathname, body: JSON.parse(String(init?.body)), init }));
}

function fileFixture(value: unknown = source) {
  return new File([JSON.stringify(value)], 'quiz-bank.authoring.json', { type: 'application/json' });
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('Nhập và quản lý Quiz từ CMS', () => {
  it('ẩn Quiz nếu tài khoản chỉ có quyền ngoài phân hệ', async () => {
    const { fetchMock } = mount(['media:read'], () => json([]));
    expect(await screen.findByRole('heading', { name: 'Thư viện media' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Quiz' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('quiz-drafts'))).toBe(true);
  });

  it('xem từ danh sách, phân trang và giữ riêng vai trò chỉ đọc', async () => {
    const { user, fetchMock } = mount(['quizzes:read'], (url) =>
      url.pathname === ENDPOINT ? (url.searchParams.get('page') === '2' ? page([{ ...quiz, draftKey: 'next' }], 21) : page([quiz], 21))
        : json({ ...quiz, status: 'approved', lessonId: 'lesson-colors' }));
    expect(await screen.findByRole('heading', { name: 'Quiz' })).toBeVisible();
    expect(screen.queryByLabelText('Tệp JSON quiz')).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Trang sau' }));
    await user.click(await screen.findByRole('button', { name: 'Mở next' }));
    expect(await screen.findByRole('heading', { name: 'What color is it?' })).toBeVisible();
    expect(screen.getByLabelText('Nội dung JSON')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Xuất bản' })).not.toBeInTheDocument();
    expect(writes(fetchMock)).toHaveLength(0);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(BASE + '/admin/quiz-drafts?page=2&limit=20');
  });

  it('lọc hàng chờ duyệt ở máy chủ và quay lại trang đầu', async () => {
    const queued: QuizDraft = { ...quiz, draftKey: 'queued-review', status: 'in_review' };
    const { user, fetchMock } = mount(['quizzes:read'], (url) =>
      url.searchParams.get('status') === 'in_review' ? page([queued]) : page([quiz], 21));
    await user.click(await screen.findByRole('button', { name: 'Trang sau' }));
    expect(await screen.findByText('Trang 2/2 · 21 câu')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Lọc theo trạng thái'), 'in_review');
    expect(await screen.findByRole('button', { name: 'Mở queued-review' })).toBeVisible();
    expect(screen.getByText('Trang 1/1 · 1 câu')).toBeVisible();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(BASE + '/admin/quiz-drafts?page=1&limit=20&status=in_review');
  });

  it('kiểm tra trước, nhập unresolved như bản nháp và tải lại danh sách', async () => {
    let imported = false;
    const { user, fetchMock } = mount(['quizzes:read', 'quizzes:write'], (url) => {
      if (url.pathname.endsWith('/import/preview')) return preview();
      if (url.pathname.endsWith('/import')) {
        imported = true;
        return json({ batchId: 'import-batch', createdCount: 1 }, 201);
      }
      return page(imported ? [quiz] : []);
    });
    await user.upload(await screen.findByLabelText('Tệp JSON quiz'), fileFixture());
    expect(writes(fetchMock)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Kiểm tra tệp' }));
    expect(await screen.findByText('1 câu · 0 lỗi · 1 mục cần bổ sung')).toBeVisible();
    expect(screen.getByText(/Thiếu URL ảnh\./)).toBeVisible();
    expect(writes(fetchMock).map(({ path }) => path)).toEqual([ENDPOINT + '/import/preview']);
    await user.click(screen.getByRole('button', { name: 'Nhập bản nháp' }));
    expect(await screen.findByText('Đã nhập 1 bản nháp. Chưa xuất bản câu nào.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Mở color-1' })).toBeVisible();
    const [checked, committed] = writes(fetchMock);
    expect(checked.body).toEqual({ package: source });
    expect(committed.body).toEqual({ package: source, fingerprint: 'preview-fingerprint', idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/u) });
    expect(new Headers(committed.init?.headers).get('Authorization')).toBe('Bearer login-first');
  });

  it('không nhập nếu bản xem trước phát hiện lỗi', async () => {
    const { user, fetchMock } = mount(['quizzes:write'], () => preview({ errorCount: 1 }));
    await user.upload(await screen.findByLabelText('Tệp JSON quiz'), fileFixture());
    await user.click(screen.getByRole('button', { name: 'Kiểm tra tệp' }));
    expect(await screen.findByRole('button', { name: 'Nhập bản nháp' })).toBeDisabled();
    expect(writes(fetchMock)).toHaveLength(1);
  });

  it('mất phản hồi nhập: không tự gửi lại; nhấn thử lại dùng đúng khoá của gói', async () => {
    let attempts = 0;
    const { user, fetchMock } = mount(['quizzes:write'], (url) => {
      if (url.pathname.endsWith('/import/preview')) return preview();
      attempts += 1;
      if (attempts === 1) throw new TypeError('lost connection');
      return json({ batchId: 'import-batch', createdCount: 1 });
    });
    await user.upload(await screen.findByLabelText('Tệp JSON quiz'), fileFixture());
    await user.click(screen.getByRole('button', { name: 'Kiểm tra tệp' }));
    const importButton = await screen.findByRole('button', { name: 'Nhập bản nháp' });
    await user.click(importButton);
    expect(await screen.findByText(/Chưa xác nhận được kết quả nhập/)).toBeVisible();
    expect(attempts).toBe(1);
    await user.click(importButton);
    expect(await screen.findByText(/Đã nhập 1 bản nháp/)).toBeVisible();
    const imports = writes(fetchMock).filter(({ path }) => path.endsWith('/import'));
    expect(imports).toHaveLength(2);
    expect(imports[0].body).toEqual(imports[1].body);
  });

  it('chọn bài, lưu URL theo revision, chỉ gửi duyệt khi đã lưu và đủ dữ liệu', async () => {
    const updated: QuizDraft = { ...quiz, lessonId: 'lesson-colors', revision: 2, content: { image_url: 'https://images.example.test/red.png' } };
    const { user, fetchMock } = mount(['quizzes:read', 'quizzes:write', 'lessons:read'], (url, init) => {
      if (url.pathname.endsWith('/lessons')) return json([{ id: 'lesson-colors', titleVi: 'Màu sắc' }]);
      if (init.method === 'PATCH') return json(updated);
      if (init.method === 'POST') return json({ ...updated, status: 'in_review', revision: 3 });
      if (url.pathname === ENDPOINT) return page();
      return json({ ...quiz, issues: [{ path: 'lessonId', message: 'Thiếu bài học', severity: 'warning' }] });
    });
    await user.click(await screen.findByRole('button', { name: 'Quiz' }));
    await user.click(await screen.findByRole('button', { name: 'Mở color-1' }));
    const submit = await screen.findByRole('button', { name: 'Gửi duyệt' });
    expect(submit).toBeDisabled();
    const lesson = screen.getByLabelText('Bài học hiện có (mã)');
    await waitFor(() => { expect(lesson).toHaveAttribute('list'); });
    await user.type(lesson, 'lesson-colors');
    fireEvent.change(screen.getByLabelText('Nội dung JSON'), { target: { value: JSON.stringify(updated.content) } });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    expect(await screen.findByText('Đã lưu bản nháp.')).toBeVisible();
    expect(submit).not.toBeDisabled();
    await user.click(submit);
    expect(await screen.findByText('Đã gửi câu hỏi để duyệt.')).toBeVisible();
    expect(writes(fetchMock).map(({ path, body }) => ({ path, body }))).toEqual([
      { path: ENDPOINT + '/stored-1', body: {
        expectedRevision: 1, lessonId: 'lesson-colors', quizType: 'single_choice', prompt: quiz.prompt,
        sortOrder: 1, content: updated.content,
      } },
      { path: ENDPOINT + '/stored-1/submit', body: { expectedRevision: 2 } },
    ]);
  });

  it('chỉ người duyệt trả về kèm lý do hoặc duyệt; duyệt không xuất bản', async () => {
    const inReview: QuizDraft = { ...quiz, lessonId: 'lesson-colors', status: 'in_review', revision: 3 };
    const { user, fetchMock } = mount(['quizzes:read', 'quizzes:review'], (url, init) => {
      if (url.pathname === ENDPOINT) return page([inReview]);
      if (init.method === 'POST') {
        return json({ ...inReview, status: 'draft', reviewNote: JSON.parse(String(init.body)).note, revision: 4 });
      }
      return json(inReview);
    });
    await user.click(await screen.findByRole('button', { name: 'Mở color-1' }));
    expect(await screen.findByRole('button', { name: 'Duyệt bản nháp' })).toBeEnabled();
    expect(screen.queryByLabelText('Tệp JSON quiz')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xuất bản' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Trả về bản nháp' }));
    const confirm = screen.getByRole('button', { name: 'Xác nhận trả về' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText('Lý do trả về'), 'Đổi ảnh thành màu đỏ.');
    await user.click(confirm);
    expect(await screen.findByText(/Ghi chú duyệt: Đổi ảnh/)).toBeVisible();
    expect(writes(fetchMock)).toEqual([expect.objectContaining({
      path: ENDPOINT + '/stored-1/return', body: { expectedRevision: 3, note: 'Đổi ảnh thành màu đỏ.' },
    })]);
  });

  it('người xuất bản phải xác nhận riêng, sau đó thấy mã câu mới', async () => {
    const approved: QuizDraft = { ...quiz, lessonId: 'lesson-colors', status: 'approved', revision: 5 };
    const { user, fetchMock } = mount(['quizzes:read', 'quizzes:publish'], (url, init) => {
      if (url.pathname === ENDPOINT) return page([approved]);
      if (init.method === 'POST') return json({ ...approved, status: 'published', publishedQuizId: 'new-runtime-id', revision: 6 });
      return json(approved);
    });
    await user.click(await screen.findByRole('button', { name: 'Mở color-1' }));
    await user.click(await screen.findByRole('button', { name: 'Xuất bản' }));
    expect(writes(fetchMock)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(writes(fetchMock)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Xuất bản' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận xuất bản' }));
    expect(await screen.findByText('new-runtime-id')).toBeVisible();
    expect(writes(fetchMock)).toEqual([expect.objectContaining({
      path: ENDPOINT + '/stored-1/publish', body: { expectedRevision: 5 },
    })]);
  });

  it('không tự lặp PATCH/POST sau 401 hoặc dùng mã bản nháp sang route khác', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401));
    const refresh = vi.fn().mockResolvedValue('updated-token');
    const api = createCmsApiClient({ baseUrl: BASE, fetchImpl, getAccessToken: () => 'first', onUnauthorized: refresh }).quizDrafts!;
    const { lessonId, quizType, prompt, sortOrder, content } = quiz;
    await expect(api.edit('stored-1', { expectedRevision: 1, lessonId, quizType, prompt, sortOrder, content })).rejects.toThrow(/đăng nhập/);
    await expect(api.transition('stored-1', 'publish', 5)).rejects.toThrow(/đăng nhập/);
    for (const id of ['..', '%2e%2e', 'id/other', 'a\\b']) {
      await expect(api.get(id)).rejects.toThrow();
    }
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('giữ nội dung sửa khi phiên bản cũ và chỉ tải bản mới sau xác nhận', async () => {
    const serverRevision: QuizDraft = { ...quiz, prompt: 'Server revision', revision: 2 };
    let lastFetched = false;
    const { user, fetchMock } = mount(['quizzes:read', 'quizzes:write'], (url, init) => {
      if (url.pathname === ENDPOINT) return page();
      if (init.method === 'PATCH') return json({ message: 'Version conflict' }, 409);
      if (lastFetched) return json(serverRevision);
      lastFetched = true;
      return json(quiz);
    });
    await user.click(await screen.findByRole('button', { name: 'Mở color-1' }));
    const prompt = await screen.findByLabelText('Câu hỏi');
    await user.type(prompt, ' edited');
    await user.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    expect(await screen.findByText(/người khác đã thay đổi câu hỏi/)).toBeVisible();
    expect(prompt).toHaveValue('What color is it? edited');
    expect(screen.getByRole('button', { name: 'Lưu bản nháp' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Tải bản mới' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận tải lại' }));
    await waitFor(() => { expect(prompt).toHaveValue('Server revision'); });
    expect(writes(fetchMock)).toHaveLength(1);
  });

  it('chỉ gửi gói đã gắn ánh xạ sau kiểm tra, giữ phần còn thiếu và ưu tiên ID bài theo câu', async () => {
    const double = { ...source, questions: [
      sourceRow,
      { ...sourceRow, draft_key: 'audio-2', content: {
        image_url: { $asset: 'design-ref' }, audio_url: { $audio: 'audio-red' },
        second_audio: { $audio: 'not-uploaded' },
      } },
    ] };
    const { user, fetchMock } = mount(['quizzes:write'], () => preview({ total: 2 }));
    await user.upload(await screen.findByLabelText('Tệp JSON quiz'), fileFixture(double));
    await user.click(screen.getByText('Gắn hàng loạt URL và bài học (không bắt buộc)'));
    await user.upload(screen.getByLabelText('Tệp ánh xạ ảnh'), fileFixture({
      assets: [
        { asset_id: 'red-cup', scope: 'runtime_candidate', url: 'https://images.example.test/red.png' },
        { asset_id: 'design-ref', scope: 'design_only', url: 'https://images.example.test/design.png' },
      ],
    }));
    await user.upload(screen.getByLabelText('Tệp ánh xạ âm thanh'), fileFixture({
      audio: { 'audio-red': 'https://audio.example.test/red.mp3', 'not-uploaded': null },
    }));
    await user.upload(screen.getByLabelText('Tệp ánh xạ bài học'), fileFixture({
      lessons: { colors: 'lesson-1' }, lesson_ids_by_draft: { 'audio-2': 'lesson-2' }, activate_on_create: true,
    }));
    expect(writes(fetchMock)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Kiểm tra tệp' }));
    expect(await screen.findByText(/Đã gắn 1 vị trí ảnh, 1 vị trí âm thanh và 2 câu/)).toBeVisible();
    expect(writes(fetchMock)).toEqual([expect.objectContaining({
      path: ENDPOINT + '/import/preview',
      body: { package: { ...source, questions: [
        { ...sourceRow, lesson_id: 'lesson-1', content: {
          ...sourceRow.content, choices: [{ image_url: 'https://images.example.test/red.png' }],
        } },
        { ...double.questions[1], lesson_id: 'lesson-2', content: {
          image_url: { $asset: 'design-ref' }, audio_url: 'https://audio.example.test/red.mp3',
          second_audio: { $audio: 'not-uploaded' },
        } },
      ] } },
    })]);
    expect(sourceRow.content).toHaveProperty(['choices', '0', 'image_url'], { $asset: 'red-cup' });
  });

  it('từ chối URL ngoài HTTPS, thông tin đăng nhập và mã ảnh trùng; không sửa gói gốc', async () => {
    const same = await bindQuizPackage(source, { audio: fileFixture({ audio: { placeholder: null } }) });
    expect(same.source).toEqual(source);
    expect(await bindQuizPackage(source, {})).toEqual({
      source, bound: { imageRefs: 0, audioRefs: 0, lessonRows: 0 },
    });
    for (const url of ['http://images.example.test/red.png', 'https://user:password@images.example.test/a.png', 'https:\\path', 'https://a.test/a b']) {
      await expect(bindQuizPackage(source, { art: fileFixture({ assets: [{ asset_id: 'red-cup', url }] }) })).rejects.toThrow(/HTTPS/);
    }
    await expect(bindQuizPackage(source, {
      art: fileFixture({ assets: [{ asset_id: 'red-cup', url: null }, { asset_id: 'red-cup', url: 'https://images.example.test/a.png' }] }),
    })).rejects.toThrow(/trùng mã/);
    expect(sourceRow.content).toHaveProperty(['choices', '0', 'image_url'], { $asset: 'red-cup' });
  });

  it('chặn tệp rỗng, quá dung lượng hoặc hơn 1000 dòng trước mọi request', async () => {
    expect(await readQuizPackage(fileFixture({ ...source, questions: Array(1000).fill(sourceRow) })))
      .toEqual(expect.objectContaining({ schema_version: source.schema_version }));
    await expect(readQuizPackage(fileFixture({ ...source, questions: Array(1001).fill(sourceRow) }))).rejects.toThrow(/1\.000/);
    await expect(readQuizPackage(new File(['X'.repeat(MAX_QUIZ_FILE_BYTES + 1)], 'too-big.json'))).rejects.toThrow(/2 MiB/);
    await expect(readQuizPackage(new File([], 'empty.json'))).rejects.toThrow(/rỗng/);
    await expect(readQuizPackage(new File(['{broken'], 'broken.json'))).rejects.toThrow(/không phải JSON/);
    await expect(readQuizPackage(fileFixture({ questions: [], schema_version: 'other' }))).rejects.toThrow(/Sai định dạng/);
  });
});
