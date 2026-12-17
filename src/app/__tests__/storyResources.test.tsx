import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import type { AdminAuthClient } from '../../auth/adminAuthClient';

const base = 'http://localhost:3000/api';
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});
const draft = {
  title: 'Tìm cánh cửa', characterId: 'kiko', episode: 2, startNode: 'hello',
  nodes: {
    hello: {type: 'dialog', lines: [{speaker: 'kiko', en: 'Open the door', vi: 'Mở cửa nào'}], next: 'choice'},
    choice: {type: 'choice', prompt: {en: 'Which way?', vi: 'Lối nào?'}, options: [
      {en: 'Up', vi: 'Lên trên', next: 'ladder'}, {en: 'Down', vi: 'Xuống dưới', next: 'steps'},
    ]},
    ladder: {type: 'dialog', lines: ['A ladder!'], next: 'game'},
    steps: {type: 'dialog', lines: ['Some steps!'], next: 'game'},
    game: {type: 'game', gameId: 'boss', bossId: 'toy_crab', intro: {en: 'Ready?'}, next: 'end'},
    end: {type: 'reward', stars: 3, lines: [{en: 'Well done!', vi: 'Giỏi lắm!'}]},
  },
};
const boss = {id: 'toy_crab', name: 'Cua đồ chơi', taunts: ['Hello!'], hurtLines: ['Oops!'], defeatLine: 'See you!'};

function setup(permissions: string[], reply: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const authClient: AdminAuthClient = {
    refresh: vi.fn().mockResolvedValue({accessToken: 'fixture-token', admin: {
      id: 'fixture-editor', email: 'editor@example.test', roles: [], permissions,
    }}),
    login: vi.fn(), logout: vi.fn(),
  };
  const fetchMock = vi.fn<typeof fetch>((input, init = {}) => Promise.resolve(reply(new URL(String(input)), init)));
  vi.stubGlobal('fetch', fetchMock);
  render(<App authClient={authClient} apiBaseUrl={base} />);
  return { fetchMock, user: userEvent.setup() };
}
const error = (status: number, message: string) => response({statusCode: status, message}, status);
const jsonInput = (label: RegExp, data: unknown) => fireEvent.change(screen.getByLabelText(label), {
  target: {value: typeof data === 'string' ? data : JSON.stringify(data)},
});
const requests = (fetchMock: ReturnType<typeof setup>['fetchMock'], method: string) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === method);

afterEach(() => vi.unstubAllGlobals());

describe('C-07 trong E-Kids CMS', () => {
  it('không mở phân hệ không có quyền, và quyền xem không cho sửa hay ẩn', async () => {
    const { fetchMock } = setup(['story-episodes:read'], () => response([
      {id: 'fixture_ep2', characterId: 'kiko', episodeNo: 2, version: 1, dataJson: JSON.stringify(draft)},
    ]));
    expect(await screen.findByRole('heading', {name: 'Tập truyện'})).toBeVisible();
    expect(await screen.findByRole('row', {name: /fixture_ep2/})).toBeVisible();
    expect(screen.queryByRole('button', {name: 'Boss'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: /Tạo mới|Sửa fixture_ep2|Ẩn fixture_ep2/})).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([url, init]) =>
      new URL(String(url)).pathname === '/api/story-episodes' && init?.method === 'GET')).toBe(true);
  });

  it('xem trước nhánh truyện không ghi, kiểm tra và tạo tập qua API thật của client', async () => {
    let saved = false;
    const {fetchMock, user} = setup(['story-episodes:read', 'story-episodes:write'], (url, init) => {
      const path = url.pathname;
      if (path === '/api/story-episodes/validate' && init.method === 'POST') return response({valid: true, issues: []});
      if (path === '/api/story-episodes/fixture_ep2') return error(404, 'Không tìm thấy');
      const row = {id: 'fixture_ep2', characterId: 'kiko', episodeNo: 2, version: 1, dataJson: JSON.stringify({...draft, id: 'fixture_ep2'})};
      if (path === '/api/story-episodes' && init.method === 'POST') {saved = true; return response(row, 201);}
      return response(saved ? [row] : []);
    });
    await user.click(await screen.findByRole('button', {name: 'Tạo mới'}));
    fireEvent.change(screen.getByLabelText(/Mã tập truyện/), {target: {value: 'fixture_ep2'}});
    jsonInput(/Dữ liệu tập truyện/, draft);
    await user.click(screen.getByRole('button', {name: 'Xem trước'}));
    expect(screen.getByText('Tìm cánh cửa')).toBeVisible();
    const storyList = screen.getByRole('list', {name: 'Các bước từ đầu tập'});
    expect(Array.from(storyList.children).map((li) => li.querySelector('strong')?.textContent)).toEqual([
      'hello', 'choice', 'ladder', 'steps', 'game', 'end',
    ]);
    const steps = within(storyList);
    expect(steps.getByText('Mở cửa nào')).toBeVisible();
    expect(steps.getByText('Lối nào?')).toBeVisible();
    expect(steps.getByText('A ladder!')).toBeVisible();
    expect(steps.getByText('Some steps!')).toBeVisible();
    expect(steps.getAllByText('Trò chơi: boss · Boss: toy_crab')).toHaveLength(1);
    expect(steps.getByText('Sao thưởng: 3')).toBeVisible();
    expect(requests(fetchMock, 'POST')).toHaveLength(0);
    await user.click(screen.getByRole('button', {name: 'Kiểm tra'}));
    expect(await screen.findByText('Hợp lệ')).toBeVisible();
    expect(JSON.parse(String(requests(fetchMock, 'POST')[0][1]?.body))).toMatchObject({dataJson: {...draft, id: 'fixture_ep2'}});
    await user.click(screen.getByRole('button', {name: 'Lưu'}));
    expect(await screen.findByText('Đã lưu thành công.')).toBeVisible();
    expect(await screen.findByRole('row', {name: /fixture_ep2/})).toBeVisible();
    expect(requests(fetchMock, 'POST').map(([url]) => new URL(String(url)).pathname)).toEqual([
      '/api/story-episodes/validate', '/api/story-episodes',
    ]);
  });

  it('không dùng báo cáo của mã hoặc nội dung cũ, kể cả khi hoàn tác về đúng JSON ban đầu', async () => {
    let finish!: (value: Response) => void;
    let checkCount = 0;
    const { fetchMock, user } = setup(['bosses:read', 'bosses:write'], (url) => {
      if (url.pathname !== '/api/bosses/validate') return response([]);
      checkCount += 1;
      return checkCount === 1 ? new Promise<Response>((resolve) => { finish = resolve; }) : response({valid: false, issues: ['missing defeatLine']});
    });
    await user.click(await screen.findByRole('button', {name: 'Tạo mới'}));
    const id = screen.getByLabelText(/Mã boss/);
    const body = {name: boss.name, taunts: boss.taunts, hurtLines: boss.hurtLines, defeatLine: boss.defeatLine};
    fireEvent.change(id, {target: {value: 'draft_boss'}});
    jsonInput(/Dữ liệu boss/, body);
    await user.click(screen.getByRole('button', {name: 'Kiểm tra'}));
    fireEvent.change(id, {target: {value: 'new_boss'}});
    jsonInput(/Dữ liệu boss/, {...body, name: 'Tên khác'});
    jsonInput(/Dữ liệu boss/, body);
    await act(async () => { finish(response({valid: true, issues: []})); });
    expect(screen.queryByText('Hợp lệ')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Kiểm tra'}));
    expect(await screen.findByText('missing defeatLine')).toBeVisible();
    fireEvent.change(id, {target: {value: 'edited_after_result'}});
    expect(screen.queryByText('missing defeatLine')).not.toBeInTheDocument();
    expect(requests(fetchMock, 'POST').map(([, init]) => JSON.parse(String(init?.body)).dataJson.id)).toEqual(['draft_boss', 'new_boss']);
  });

  it('xem trước lỗi cấu trúc, vòng lặp và đích thiếu mà không chạy HTML hoặc gọi API kiểm tra', async () => {
    const {fetchMock, user} = setup(['story-episodes:write'], () => response([]));
    await user.click(await screen.findByRole('button', {name: 'Tạo mới'}));
    await user.click(screen.getByRole('button', {name: 'Xem trước'}));
    jsonInput(/Dữ liệu tập truyện/, '{');
    expect(screen.getByText('JSON chưa đúng cú pháp.', {exact: true})).toBeVisible();
    jsonInput(/Dữ liệu tập truyện/, {
      ...draft, startNode: 'choose', nodes: {
        choose: {type: 'choice', options: [{en: 'Loop', next: 'choose'}, {en: 'Away', next: 'toString'}, {en: 'Stay', next: 'finish'}]},
        finish: {type: 'reward', stars: 1, lines: ['<img src=x>']},
      },
    });
    expect(screen.getByText('Có vòng lặp tại bước “choose”.')).toBeVisible();
    expect(screen.getByText(/trỏ tới bước không tồn tại: toString/)).toBeVisible();
    const tree = within(screen.getByRole('list', {name: 'Các bước từ đầu tập'}));
    expect(tree.getByText('<img src=x>')).toBeVisible();
    expect(tree.queryByRole('img')).not.toBeInTheDocument();
    expect(requests(fetchMock, 'POST')).toHaveLength(0);
  });

  it('hiện lỗi 409 khi boss còn được dùng và đòi xác nhận trước khi sửa boss ẩn', async () => {
    const hiddenBoss = {...boss, id: 'hidden_crab', name: 'Cua đang ngủ'};
    let hidden = true;
    const failure = 'Still used by episode(s): fixture_ep2. Change or delete them first.';
    const {fetchMock, user} = setup(['bosses:read', 'bosses:write'], (url, init) => {
      if (url.pathname === '/api/bosses/toy_crab' && init.method === 'DELETE') return error(409, failure);
      const row = {id: 'hidden_crab', dataJson: JSON.stringify(hiddenBoss), version: hidden ? 1 : 2, deletedAt: hidden ? 1700000000000 : null};
      if (url.pathname === '/api/bosses/hidden_crab' && init.method === 'PATCH') {
        hidden = false;
        return response({...row, version: 2, deletedAt: null});
      }
      return response([
        {id: 'toy_crab', dataJson: JSON.stringify(boss), version: 1, deletedAt: null},
        ...(!hidden || url.searchParams.get('includeDeleted') === 'true' ? [row] : []),
      ]);
    });
    await user.click(await screen.findByRole('button', {name: 'Ẩn toy_crab'}));
    await user.click(screen.getByRole('button', {name: 'Xác nhận ẩn toy_crab'}));
    expect(await screen.findByText(failure)).toBeVisible();
    expect(screen.getByRole('row', {name: /toy_crab/})).toBeVisible();
    await user.click(screen.getByRole('checkbox', {name: 'Hiện mục đã ẩn'}));
    await user.click(await screen.findByRole('button', {name: 'Sửa hidden_crab'}));
    await user.click(screen.getByRole('button', {name: 'Xem trước'}));
    expect(screen.getByText('Cua đang ngủ')).toBeVisible();
    expect(screen.getByText('See you!')).toBeVisible();
    await user.click(screen.getByRole('button', {name: 'Lưu và hiện lại'}));
    expect(requests(fetchMock, 'PATCH')).toHaveLength(0);
    const confirmation = screen.getByRole('button', {name: 'Xác nhận lưu và hiện lại'});
    const form = confirmation.closest('form');
    if (!form) throw new Error('missing form');
    fireEvent.submit(form);
    expect(requests(fetchMock, 'PATCH')).toHaveLength(0);
    await user.click(confirmation);
    expect(await screen.findByText('Đã lưu thành công.')).toBeVisible();
    expect(requests(fetchMock, 'PATCH')).toHaveLength(1);
    expect(JSON.parse(String(requests(fetchMock, 'PATCH')[0][1]?.body))).toEqual({dataJson: hiddenBoss});
  });

  it('tái sử dụng bản xem trước cho nhân vật hiện có', async () => {
    const {fetchMock, user} = setup(['characters:write'], () => response([]));
    await user.click(await screen.findByRole('button', {name: 'Tạo mới'}));
    jsonInput(/Dữ liệu nhân vật/, {name: 'Kiko thử nghiệm', intro: 'Welcome to our story!', lines: {hello: ['Hi!'], cheer: ['Well done!'], oops: ['Try again!'], bye: ['See you!']}});
    await user.click(screen.getByRole('button', {name: 'Xem trước'}));
    expect(screen.getByText('Kiko thử nghiệm')).toBeVisible();
    expect(screen.getByText('Welcome to our story!')).toBeVisible();
    expect(screen.getByText('See you!')).toBeVisible();
    expect(requests(fetchMock, 'POST')).toHaveLength(0);
  });
});
