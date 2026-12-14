import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { createCmsApiClient } from '../../api/cmsApiClient';
import type { AdminAuthClient } from '../../auth/adminAuthClient';

const base = 'http://localhost:3000/api';
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const media = (id: string, type = 'image') => ({ id, type, url: 'https://example.test/no-preview', originalName: id + '.fixture', sizeBytes: 4 });
const auth = (permissions: string[], accessToken = 'fixture-first') => ({
  accessToken, admin: { id: 'fixture-editor', email: 'editor@example.test', roles: [], permissions },
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function mount(permissions: string[], reply: (url: URL, init: RequestInit) => Response | Promise<Response>, refreshed = permissions) {
  const authClient: AdminAuthClient = {
    refresh: vi.fn().mockResolvedValueOnce(auth(permissions)).mockResolvedValue(auth(refreshed, 'fixture-next')),
    login: vi.fn(), logout: vi.fn(),
  };
  const fetchMock = vi.fn<typeof fetch>((input, init = {}) => Promise.resolve(reply(new URL(String(input)), init)));
  vi.stubGlobal('fetch', fetchMock);
  render(<App authClient={authClient} apiBaseUrl={base} />);
  return { fetchMock, authClient, user: userEvent.setup() };
}
const writes = (fetchMock: ReturnType<typeof mount>['fetchMock']) => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
const clipboardBefore = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
afterEach(() => {
  vi.unstubAllGlobals();
  if (clipboardBefore) Object.defineProperty(navigator, 'clipboard', clipboardBefore);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

describe('Thư viện media CMS', () => {
  it('không xem và không gọi media nếu thiếu cả hai quyền', async () => {
    const { fetchMock } = mount([], () => json([]));
    expect(await screen.findByText('Chưa có quyền truy cập phân hệ')).toBeVisible();
    expect(screen.queryByRole('button', {name: 'Thư viện media'})).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('quyền đọc xem, phân trang, lọc và sao chép mã; không tải tệp hay tự lấy URL', async () => {
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined).mockRejectedValueOnce(new Error('clipboard denied')) };
    const { fetchMock, user } = mount(['media:read'], (url) => {
      if (url.searchParams.get('type') === 'audio') return json([media('audio', 'audio')]);
      if (url.searchParams.get('offset') === '20') return json([media('page-2')]);
      return json(Array.from({length: 21}, (_, n) => media('asset-' + n)));
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
    expect(await screen.findByText('asset-0.fixture')).toBeVisible();
    expect(screen.queryByText('asset-20.fixture')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Tải lên'})).not.toBeInTheDocument();
    const copy = screen.getByRole('button', {name: 'Sao chép mã asset-0'});
    await user.click(copy);
    expect(await screen.findByText(/Không thể sao chép tự động/)).toBeVisible();
    expect(screen.getByText('asset-0')).toBeVisible();
    await user.click(copy);
    expect(await screen.findByText('Đã sao chép mã media.')).toBeVisible();
    expect(clipboard.writeText).toHaveBeenLastCalledWith('asset-0');
    await user.click(screen.getByRole('button', {name: 'Trang sau'}));
    expect(await screen.findByText('page-2.fixture')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Loại tệp'), 'audio');
    expect(await screen.findByText('audio.fixture')).toBeVisible();
    expect(screen.queryByText('page-2.fixture')).not.toBeInTheDocument();
    const urls = fetchMock.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.every((url) => url.origin === 'http://localhost:3000' && url.pathname === '/api/media' && url.searchParams.get('limit') === '21')).toBe(true);
    expect(urls.map((url) => [url.searchParams.get('offset'), url.searchParams.get('type')])).toEqual([['0', null], ['20', null], ['0', 'audio']]);
    expect(writes(fetchMock)).toHaveLength(0);
  });

  it('bỏ kết quả danh sách đến muộn khi đổi bộ lọc', async () => {
    const slow = deferred<Response>();
    const { user } = mount(['media:read'], (url) => url.searchParams.get('type') === 'audio' ? json([media('fresh', 'audio')]) : slow.promise);
    await user.selectOptions(await screen.findByLabelText('Loại tệp'), 'audio');
    expect(await screen.findByText('fresh.fixture')).toBeVisible();
    await act(async () => { slow.resolve(json([media('stale')])); });
    expect(screen.queryByText('stale.fixture')).not.toBeInTheDocument();
    expect(screen.getByText('fresh.fixture')).toBeVisible();
  });

  it('quyền ghi gửi đúng FormData, chặn gửi lặp khi đang chờ và hiển thị mã thật từ API', async () => {
    const pending = deferred<Response>();
    const { fetchMock, user } = mount(['media:write'], () => pending.promise);
    const picker = await screen.findByLabelText('Tệp ảnh hoặc âm thanh');
    const file = new File(['synthetic audio'], 'fixture.wav', {type: 'audio/wav'});
    await user.upload(picker, file);
    await user.type(screen.getByLabelText('Mô tả thay thế (không bắt buộc)'), '  Tiếng chuông mẫu  ');
    const button = screen.getByRole('button', {name: 'Tải lên'});
    const form = button.closest('form');
    if (!form) throw new Error('missing upload form');
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(writes(fetchMock)).toHaveLength(1);
    const [url, init] = writes(fetchMock)[0];
    expect(String(url)).toBe(base + '/media/upload');
    expect(init?.credentials).toBe('omit');
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer fixture-first');
    expect(headers.get('Content-Type')).toBeNull();
    const body = init?.body;
    expect(body).toBeInstanceOf(FormData);
    if (!(body instanceof FormData)) throw new Error('missing multipart body');
    expect(Array.from(body.keys())).toEqual(['file', 'altText']);
    expect(body.get('file')).toBe(file);
    expect(body.get('altText')).toBe('Tiếng chuông mẫu');
    expect(button).toBeDisabled();
    await act(async () => { pending.resolve(json(media('generated-audio', 'audio'), 201)); });
    expect(await screen.findByText('Đã tải lên.')).toBeVisible();
    expect(screen.getByRole('button', {name: 'Sao chép mã generated-audio'})).toBeVisible();
    expect((picker as HTMLInputElement).files).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.upload(picker, new File(['next fixture'], 'next.wav', {type: 'audio/wav'}));
    expect(screen.queryByText('Đã tải lên.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Sao chép mã generated-audio'})).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('không gửi tệp rỗng hoặc MIME ngoài ảnh/âm thanh', async () => {
    const { fetchMock, user } = mount(['media:write'], () => json(media('must-not-upload'), 201));
    const picker = await screen.findByLabelText('Tệp ảnh hoặc âm thanh');
    for (const file of [new File([], 'empty.png', {type: 'image/png'}), new File(['fixture'], 'file.txt', {type: 'text/plain'})]) {
      fireEvent.change(picker, {target: {files: [file]}});
      await user.click(screen.getByRole('button', {name: 'Tải lên'}));
      expect(screen.getByText('Chọn một tệp ảnh hoặc âm thanh không rỗng.')).toBeVisible();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('không tự gửi lại hoặc báo thành công khi 5xx hoặc phản hồi 201 thiếu mã', async () => {
    let attempt = 0;
    const { fetchMock, user } = mount(['media:read', 'media:write'], (_url, init) => {
      if (init.method === 'GET') return json([]);
      attempt += 1;
      return attempt === 1 ? json({message: 'Dịch vụ lưu chưa phản hồi'}, 502) : json({type: 'image', url: 'https://example.test/missing-id'}, 201);
    });
    const picker = await screen.findByLabelText('Tệp ảnh hoặc âm thanh');
    const file = new File(['fixture'], 'cover.png', {type: 'image/png'});
    await user.upload(picker, file);
    await user.click(screen.getByRole('button', {name: 'Tải lên'}));
    expect(await screen.findByText(/Tệp có thể đã được lưu/)).toBeVisible();
    expect(writes(fetchMock)).toHaveLength(1);
    expect(screen.queryByText('Đã tải lên.')).not.toBeInTheDocument();
    expect((picker as HTMLInputElement).files?.[0]).toBe(file);
    await user.click(screen.getByRole('button', {name: 'Tải lại danh sách'}));
    expect(writes(fetchMock)).toHaveLength(1);
    await user.click(screen.getByRole('button', {name: 'Tải lên'}));
    expect(await screen.findByText(/Tệp có thể đã được lưu/)).toBeVisible();
    expect(writes(fetchMock)).toHaveLength(2);
    expect(screen.queryByText('Đã tải lên.')).not.toBeInTheDocument();
  });

  it('hiện lỗi từ chối chắc chắn mà không báo tệp có thể đã lưu', async () => {
    const { fetchMock, user } = mount(['media:write'], () => json({message: 'Tệp vượt giới hạn máy chủ'}, 413));
    await user.upload(await screen.findByLabelText('Tệp ảnh hoặc âm thanh'), new File(['fixture'], 'cover.png', {type: 'image/png'}));
    await user.click(screen.getByRole('button', {name: 'Tải lên'}));
    expect(await screen.findByText('Tệp vượt giới hạn máy chủ')).toBeVisible();
    expect(screen.queryByText(/Tệp có thể đã được lưu/)).not.toBeInTheDocument();
    expect(writes(fetchMock)).toHaveLength(1);
  });

  it('401 chỉ làm mới phiên, không lặp POST; phiên chỉ đọc không giữ cửa tải lên cũ', async () => {
    const { fetchMock, user, authClient } = mount(['media:write'], (_url, init) => init.method === 'POST'
      ? json({message: 'Unauthorized'}, 401)
      : json([media('read-after-refresh')]), ['media:read']);
    await user.upload(await screen.findByLabelText('Tệp ảnh hoặc âm thanh'), new File(['fixture'], 'cover.png', {type: 'image/png'}));
    await user.click(screen.getByRole('button', {name: 'Tải lên'}));
    expect(await screen.findByText('read-after-refresh.fixture')).toBeVisible();
    expect(authClient.refresh).toHaveBeenCalledTimes(2);
    expect(writes(fetchMock)).toHaveLength(1);
    expect(screen.queryByRole('button', {name: 'Tải lên'})).not.toBeInTheDocument();
    expect(screen.queryByText('Đã tải lên.')).not.toBeInTheDocument();
  });

  it('báo tệp đang soạn khi chuyển phân hệ, chưa gửi tệp khi chưa bấm tải lên', async () => {
    const { fetchMock, user } = mount(['classes:read', 'media:write'], () => json([]));
    await user.click(await screen.findByRole('button', {name: 'Thư viện media'}));
    const file = new File(['fixture'], 'cover.png', {type: 'image/png'});
    await user.upload(screen.getByLabelText('Tệp ảnh hoặc âm thanh'), file);
    await user.click(screen.getByRole('button', {name: 'Lớp học'}));
    expect(await screen.findByRole('button', {name: 'Bỏ thay đổi và chuyển mục'})).toBeVisible();
    expect((screen.getByLabelText('Tệp ảnh hoặc âm thanh') as HTMLInputElement).files?.[0]).toBe(file);
    expect(writes(fetchMock)).toHaveLength(0);
    await user.click(screen.getByRole('button', {name: 'Bỏ thay đổi và chuyển mục'}));
    expect(await screen.findByRole('heading', {name: 'Lớp học'})).toBeVisible();
  });

  it('client không gửi multipart khi không có token', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const api = createCmsApiClient({baseUrl: base, getAccessToken: () => null, fetchImpl});
    await expect(api.uploadMedia?.(new File(['fixture'], 'cover.png', {type: 'image/png'}))).rejects.toThrow(/đăng nhập admin/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('làm mới danh sách sau khi tải thành công với mô tả trống', async () => {
    let saved = false;
    const { fetchMock, user } = mount(['media:read', 'media:write'], (_url, init) => {
      if (init.method === 'POST') {
        saved = true;
        return json(media('new-file'), 201);
      }
      return json(saved ? [media('new-file')] : []);
    });
    expect(await screen.findByText('Không có tệp nào trên trang này.')).toBeVisible();
    await user.upload(await screen.findByLabelText('Tệp ảnh hoặc âm thanh'), new File(['fixture'], 'cover.png', {type: 'image/png'}));
    await user.click(screen.getByRole('button', {name: 'Tải lên'}));
    expect(await screen.findByText('new-file.fixture')).toBeVisible();
    const body = writes(fetchMock)[0][1]?.body;
    if (!(body instanceof FormData)) throw new Error('missing multipart body');
    expect(Array.from(body.keys())).toEqual(['file']);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'GET']);
  });
});
