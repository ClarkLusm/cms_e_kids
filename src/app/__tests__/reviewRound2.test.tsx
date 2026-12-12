import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { CmsApiError, parseApiError } from '../../api/apiErrors';
import type { CmsApiClient } from '../../api/cmsApiClient';
import type { AdminAuthClient, AdminAuthSession } from '../../auth/adminAuthClient';

interface CharacterRow extends Record<string, unknown> {
  id: string;
  version: number;
  sortOrder: number;
  dataJson: string;
  updatedAt: number;
  deletedAt: number | null;
}

interface ClassRow extends Record<string, unknown> {
  id: string;
  code: string;
  name: string;
  gradeLevel: number | null;
  description: string | null;
  ageMin: number | null;
  ageMax: number | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: number;
  deletedAt: number | null;
}

interface LessonRow extends Record<string, unknown> {
  id: string;
  topicId: string;
  titleVi: string;
  titleEn: string;
  descriptionVi: string | null;
  level: number;
  sortOrder: number;
  minXpRequired: number;
  xpReward: number;
  isPublished: boolean;
}

const FULL_ADMIN_SESSION: AdminAuthSession = {
  accessToken: 'jwt-owner',
  admin: {
    id: 'admin-1',
    email: 'owner@ekids.vn',
    roles: ['Chủ sở hữu'],
    permissions: ['*'],
  },
};

/**
 * Tạo mock CmsApiClient mô phỏng sát hành vi thật của `api_e_kids`:
 * - StoryService.save ưu tiên `dataJson.id` trước `payload.id`, luôn đặt `deletedAt = null`, tăng `version`.
 * - StoryService.validate báo `missing id` nếu `dataJson` không có `id`.
 * - DatabaseService.update trả lỗi 500 nếu gửi `null` vào cột `NOT NULL`.
 */
function createRealisticApiMock() {
  const characters = new Map<string, CharacterRow>([
    [
      'pip',
      {
        id: 'pip',
        version: 3,
        sortOrder: 1,
        dataJson: JSON.stringify({ id: 'pip', name: 'Pip' }),
        updatedAt: 1700000000000,
        deletedAt: null,
      },
    ],
    [
      'bubu',
      {
        id: 'bubu',
        version: 2,
        sortOrder: 2,
        dataJson: JSON.stringify({ id: 'bubu', name: 'Bubu' }),
        updatedAt: 1700000000000,
        deletedAt: 1700000001000,
      },
    ],
  ]);

  const classes = new Map<string, ClassRow>([
    [
      'grade_1',
      {
        id: 'grade_1',
        code: 'G1',
        name: 'Lớp 1',
        gradeLevel: 1,
        description: 'Mô tả cũ',
        ageMin: 6,
        ageMax: 7,
        sortOrder: 1,
        isActive: true,
        updatedAt: 1700000000000,
        deletedAt: null,
      },
    ],
  ]);

  const lessons = new Map<string, LessonRow>([
    [
      'lesson_1',
      {
        id: 'lesson_1',
        topicId: 'topic_1',
        titleVi: 'Bài 1',
        titleEn: 'Lesson 1',
        descriptionVi: 'Mô tả bài 1',
        level: 1,
        sortOrder: 1,
        minXpRequired: 0,
        xpReward: 50,
        isPublished: true,
      },
    ],
  ]);

  const notNullColumns: Record<string, readonly string[]> = {
    '/classes': ['name', 'code', 'sortOrder', 'isActive'],
    '/topics': ['nameEn', 'nameVi', 'sortOrder', 'isActive'],
    '/lessons': [
      'topicId',
      'titleEn',
      'titleVi',
      'level',
      'sortOrder',
      'minXpRequired',
      'xpReward',
      'isPublished',
    ],
  };

  function parseStoryData(payload: Record<string, unknown>): Record<string, unknown> {
    const raw = payload.dataJson ?? payload.data;
    if (typeof raw === 'string') {
      return JSON.parse(raw) as Record<string, unknown>;
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return { ...(raw as Record<string, unknown>) };
    }
    throw parseApiError(400, { statusCode: 400, message: 'dataJson is required' });
  }

  function saveStoryCharacter(
    pathId: string | undefined,
    payload: Record<string, unknown>,
  ): CharacterRow {
    const data = parseStoryData(payload);
    // Hành vi thật của StoryService.save: ưu tiên data.id trước payload.id và pathId
    const rawId = [data.id, payload.id, pathId].find(
      (v): v is string => typeof v === 'string' && v.trim() !== '',
    );
    const resolvedId = rawId?.trim() ?? '';
    if (!resolvedId) {
      throw parseApiError(400, { statusCode: 400, message: 'missing id' });
    }
    if (pathId !== undefined && resolvedId !== pathId) {
      throw parseApiError(400, {
        statusCode: 400,
        message: `id in data ("${resolvedId}") must match the URL ("${pathId}")`,
      });
    }
    const existing = characters.get(resolvedId);
    const nextVersion = existing ? existing.version + 1 : 1;
    data.id = resolvedId;
    data.version = nextVersion;

    const saved: CharacterRow = {
      id: resolvedId,
      version: nextVersion,
      sortOrder: Number(payload.sortOrder ?? existing?.sortOrder ?? 0),
      dataJson: JSON.stringify(data),
      updatedAt: Date.now(),
      // Hành vi thật của StoryService.save: luôn đặt deletedAt = null
      deletedAt: null,
    };
    characters.set(resolvedId, saved);
    return saved;
  }

  const createSpy = vi.fn<CmsApiClient['create']>(async (endpoint, payload) => {
    if (endpoint === '/characters') {
      return saveStoryCharacter(undefined, payload) as never;
    }
    throw parseApiError(404, { statusCode: 404, message: 'Not found' });
  });

  const updateSpy = vi.fn<CmsApiClient['update']>(async (endpoint, id, payload) => {
    if (endpoint === '/characters') {
      return saveStoryCharacter(id, payload) as never;
    }

    const forbiddenNulls = notNullColumns[endpoint] ?? [];
    for (const col of forbiddenNulls) {
      if (col in payload && payload[col] === null) {
        throw parseApiError(500, {
          statusCode: 500,
          message: `null value in column "${col}" violates not-null constraint`,
        });
      }
    }

    if (endpoint === '/classes') {
      const existing = classes.get(id);
      if (!existing) {
        throw parseApiError(404, { statusCode: 404, message: 'classes row not found' });
      }
      const updated = { ...existing, ...payload } as ClassRow;
      classes.set(id, updated);
      return updated as never;
    }

    if (endpoint === '/lessons') {
      const existing = lessons.get(id);
      if (!existing) {
        throw parseApiError(404, { statusCode: 404, message: 'lessons row not found' });
      }
      const updated = { ...existing, ...payload } as LessonRow;
      lessons.set(id, updated);
      return updated as never;
    }

    throw parseApiError(404, { statusCode: 404, message: 'Not found' });
  });

  const validateSpy = vi.fn<CmsApiClient['validate']>(async (endpoint, payload) => {
    if (endpoint.includes('/characters')) {
      const data = parseStoryData(payload);
      if (typeof data.id !== 'string' || data.id.trim() === '') {
        return { valid: false, issues: ['missing id'] };
      }
      return { valid: true, issues: [] };
    }
    return { valid: true, issues: [] };
  });

  const getSpy = vi.fn<CmsApiClient['get']>(async (endpoint, id) => {
    if (endpoint === '/characters') {
      const found = characters.get(id);
      if (found) return found as never;
    }
    if (endpoint === '/classes') {
      const found = classes.get(id);
      if (found) return found as never;
    }
    if (endpoint === '/lessons') {
      const found = lessons.get(id);
      if (found) return found as never;
    }
    throw new CmsApiError({
      status: 404,
      kind: 'not_found',
      title: 'Không tìm thấy dữ liệu yêu cầu',
      messages: [],
    });
  });

  const listSpy = vi.fn<CmsApiClient['list']>(async (endpoint, query) => {
    if (endpoint === '/characters') {
      const all = Array.from(characters.values());
      const filtered = query?.includeDeleted
        ? all
        : all.filter((row) => row.deletedAt == null);
      return filtered as never;
    }
    if (endpoint === '/classes') {
      return Array.from(classes.values()) as never;
    }
    if (endpoint === '/lessons') {
      return Array.from(lessons.values()) as never;
    }
    return [] as never;
  });

  const apiClient: CmsApiClient = {
    list: listSpy as unknown as CmsApiClient['list'],
    get: getSpy as unknown as CmsApiClient['get'],
    create: createSpy as unknown as CmsApiClient['create'],
    update: updateSpy as unknown as CmsApiClient['update'],
    softDelete: vi.fn().mockResolvedValue({ deleted: true, deletedAt: Date.now() }),
    validate: validateSpy,
  };

  return {
    apiClient,
    characters,
    classes,
    lessons,
    createSpy,
    updateSpy,
    validateSpy,
    getSpy,
    listSpy,
  };
}

function createSignedInAuthClient(
  overrides: Partial<AdminAuthClient> = {},
): AdminAuthClient {
  return {
    refresh: vi.fn().mockResolvedValue(FULL_ADMIN_SESSION),
    login: vi.fn().mockResolvedValue(FULL_ADMIN_SESSION),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('Review vòng 2 — các ca tái hiện theo API thật', () => {
  it('Mục 1: tạo nhân vật mã momo nhưng dataJson.id = pip bị chặn ở ô JSON, không ghi đè pip; dataJson thiếu id được tự điền khi Kiểm tra và Lưu', async () => {
    const user = userEvent.setup();
    const mock = createRealisticApiMock();
    const authClient = createSignedInAuthClient();

    render(
      <App
        authClient={authClient}
        apiClient={mock.apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await user.click(await screen.findByRole('button', { name: 'Nhân vật truyện' }));
    await user.click(await screen.findByRole('button', { name: 'Tạo mới' }));

    const idInput = screen.getByLabelText(/Mã nhân vật/);
    const jsonInput = screen.getByLabelText(/Dữ liệu nhân vật/);

    await user.type(idInput, 'momo');
    fireEvent.change(jsonInput, {
      target: { value: JSON.stringify({ id: 'pip', name: 'Momo giả mạo' }) },
    });

    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    // Không được gọi POST và không được ghi đè pip
    expect(mock.createSpy).not.toHaveBeenCalled();
    expect(mock.characters.get('pip')?.version).toBe(3);
    expect(jsonInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/không khớp với mã trên biểu mẫu/i)).toBeInTheDocument();

    // Khi dataJson không có id -> CMS tự điền "momo" cho cả nút "Kiểm tra" và khi "Lưu"
    fireEvent.change(jsonInput, {
      target: { value: JSON.stringify({ name: 'Momo' }) },
    });

    await user.click(screen.getByRole('button', { name: 'Kiểm tra' }));
    expect(await screen.findByText('Hợp lệ')).toBeInTheDocument();
    expect(mock.validateSpy).toHaveBeenCalledWith(
      '/characters/validate',
      expect.objectContaining({
        id: 'momo',
        dataJson: expect.objectContaining({ id: 'momo', name: 'Momo' }),
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => {
      expect(mock.createSpy).toHaveBeenCalledTimes(1);
    });
    expect(mock.characters.get('momo')?.version).toBe(1);
    expect(mock.characters.get('pip')?.version).toBe(3);
  });

  it('Mục 2: sửa nhân vật đang ẩn (bubu) hiện nút "Lưu và hiện lại" và bắt xác nhận trước khi gửi PATCH', async () => {
    const user = userEvent.setup();
    const mock = createRealisticApiMock();
    const authClient = createSignedInAuthClient();

    render(
      <App
        authClient={authClient}
        apiClient={mock.apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await user.click(await screen.findByRole('button', { name: 'Nhân vật truyện' }));
    await screen.findByText('pip');

    await user.click(screen.getByLabelText('Hiện mục đã ẩn'));
    await screen.findByRole('button', { name: 'Sửa bubu' });
    await user.click(screen.getByRole('button', { name: 'Sửa bubu' }));

    // Nút chính phải là "Lưu và hiện lại", chưa gửi PATCH khi mới bấm lần đầu
    const saveRestoreBtn = screen.getByRole('button', { name: 'Lưu và hiện lại' });
    await user.click(saveRestoreBtn);

    expect(mock.updateSpy).not.toHaveBeenCalled();
    expect(mock.characters.get('bubu')?.deletedAt).not.toBeNull();
    expect(
      screen.getByText(/đồng thời hiện lại bản ghi/i),
    ).toBeInTheDocument();

    // Chỉ sau khi xác nhận mới gửi PATCH và làm bubu hiện lại
    await user.click(screen.getByRole('button', { name: 'Xác nhận lưu và hiện lại' }));
    await waitFor(() => {
      expect(mock.updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(mock.characters.get('bubu')?.deletedAt).toBeNull();
  });

  it('Mục 3: xóa trống ô số NOT NULL (sortOrder, level...) khi sửa báo lỗi tại ô và không gửi null gây 500; trường nullable vẫn gửi null', async () => {
    const user = userEvent.setup();
    const mock = createRealisticApiMock();
    const authClient = createSignedInAuthClient();

    render(
      <App
        authClient={authClient}
        apiClient={mock.apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    // Sửa Lớp 1: xóa trống sortOrder (NOT NULL) và description (nullable)
    await user.click(await screen.findByRole('button', { name: 'Sửa Lớp 1' }));

    const sortOrderInput = screen.getByLabelText(/Thứ tự/);
    const descriptionInput = screen.getByLabelText(/Mô tả/);
    await user.clear(sortOrderInput);
    await user.clear(descriptionInput);

    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    // Không được gửi PATCH gây lỗi 500
    expect(mock.updateSpy).not.toHaveBeenCalled();
    expect(sortOrderInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Thứ tự không được để trống/i)).toBeInTheDocument();

    // Nhập lại sortOrder = 5, giữ description trống -> gửi PATCH thành công với description: null
    await user.type(sortOrderInput, '5');
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(mock.updateSpy).toHaveBeenCalledWith(
        '/classes',
        'grade_1',
        expect.objectContaining({
          sortOrder: 5,
          description: null,
        }),
      );
    });

    // Kiểm thêm trên Bài học (/lessons): xóa trống level, minXpRequired, xpReward bị chặn tại ô
    mock.updateSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Bài học' }));
    await user.click(await screen.findByRole('button', { name: 'Sửa Bài 1' }));

    await user.clear(screen.getByLabelText(/Cấp độ/));
    await user.clear(screen.getByLabelText(/XP tối thiểu/));
    await user.clear(screen.getByLabelText(/XP thưởng/));
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    expect(mock.updateSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/Cấp độ không được để trống/i)).toBeInTheDocument();
    expect(screen.getByText(/XP tối thiểu không được để trống/i)).toBeInTheDocument();
    expect(screen.getByText(/XP thưởng không được để trống/i)).toBeInTheDocument();
  });

  it('Mục 4: đăng xuất lỗi báo rõ máy chủ chưa đăng xuất được, không báo đã đăng xuất và có nút thử lại', async () => {
    const user = userEvent.setup();
    const mock = createRealisticApiMock();
    const logoutMock = vi
      .fn<AdminAuthClient['logout']>()
      .mockRejectedValueOnce(parseApiError(503, {}))
      .mockResolvedValueOnce(undefined);
    const authClient = createSignedInAuthClient({ logout: logoutMock });

    render(
      <App
        authClient={authClient}
        apiClient={mock.apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    await screen.findByRole('button', { name: 'Đăng xuất' });
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    // Phải báo máy chủ chưa đăng xuất được, KHÔNG được báo "Đã đăng xuất"
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/máy chủ chưa đăng xuất được/i);
    expect(alert).not.toHaveTextContent(/đã đăng xuất khỏi trình duyệt/i);

    // Có nút thử lại -> bấm thử lại thành công mới chuyển về màn đăng nhập
    const retryBtn = screen.getByRole('button', { name: 'Thử đăng xuất lại' });
    await user.click(retryBtn);

    await waitFor(() => {
      expect(logoutMock).toHaveBeenCalledTimes(2);
    });
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập quản trị E-Kids CMS' }),
    ).toBeInTheDocument();
  });

  it('Mục 5: form chưa đổi bấm Hủy/tab khác không hỏi; form đã đổi thì hỏi xác nhận và chặn beforeunload', async () => {
    const user = userEvent.setup();
    const mock = createRealisticApiMock();
    const authClient = createSignedInAuthClient();

    render(
      <App
        authClient={authClient}
        apiClient={mock.apiClient}
        apiBaseUrl="http://localhost:3000/api"
      />,
    );

    // Mở form tạo mới nhưng CHƯA đổi gì -> bấm Hủy thoát ngay không hỏi
    await user.click(await screen.findByRole('button', { name: 'Tạo mới' }));
    await user.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(await screen.findByRole('button', { name: 'Tạo mới' })).toBeInTheDocument();

    // Mở form sửa Lớp 1 và chỉnh sửa -> kiểm tra beforeunload, nút Hủy và chuyển tab
    await user.click(await screen.findByRole('button', { name: 'Sửa Lớp 1' }));
    await user.type(screen.getByLabelText(/Tên lớp/), ' nâng cao');

    const beforeUnloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnloadEvent);
    expect(beforeUnloadEvent.defaultPrevented).toBe(true);

    // Bấm Hủy phải hỏi xác nhận
    await user.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.getByText(/thay đổi chưa lưu/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tiếp tục soạn' }));
    expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp 1 nâng cao');

    // Bấm chuyển sang tab "Bài học" phải hỏi xác nhận
    await user.click(screen.getByRole('button', { name: 'Bài học' }));
    expect(screen.getByText(/chuyển mục sẽ làm mất/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Tên lớp/)).toHaveValue('Lớp 1 nâng cao');

    // Xác nhận bỏ thay đổi và chuyển mục
    await user.click(screen.getByRole('button', { name: 'Bỏ thay đổi và chuyển mục' }));
    expect(await screen.findByRole('heading', { name: 'Bài học' })).toBeInTheDocument();
  });

  it('Mục 6: lỗi từng ô thì focus ô lỗi đầu tiên; lỗi lưu từ API thì cuộn tới và focus banner lỗi', async () => {
    const user = userEvent.setup();
    const mock = createRealisticApiMock();
    mock.createSpy.mockRejectedValueOnce(
      parseApiError(400, {
        statusCode: 400,
        message: ['code đã tồn tại trên hệ thống'],
      }),
    );
    const authClient = createSignedInAuthClient();

    const scrollSpy = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;

    try {
      render(
        <App
          authClient={authClient}
          apiClient={mock.apiClient}
          apiBaseUrl="http://localhost:3000/api"
        />,
      );

      await user.click(await screen.findByRole('button', { name: 'Tạo mới' }));

      // Bấm Lưu khi trống -> phải focus ô lỗi đầu tiên (Mã lớp) và gọi scrollIntoView
      await user.click(screen.getByRole('button', { name: 'Lưu' }));
      const idInput = screen.getByLabelText(/Mã lớp/);
      await waitFor(() => {
        expect(document.activeElement).toBe(idInput);
      });
      expect(scrollSpy).toHaveBeenCalled();

      // Điền đủ trường hợp lệ nhưng API trả 400 -> phải cuộn tới và focus banner lỗi ở đầu form
      scrollSpy.mockClear();
      await user.type(idInput, 'grade_2');
      await user.type(screen.getByLabelText(/Code/), 'G2');
      await user.type(screen.getByLabelText(/Tên lớp/), 'Lớp 2');
      await user.click(screen.getByRole('button', { name: 'Lưu' }));

      const alertBanner = await screen.findByRole('alert');
      expect(alertBanner).toHaveTextContent('code đã tồn tại trên hệ thống');
      await waitFor(() => {
        expect(
          document.activeElement === alertBanner ||
            alertBanner.contains(document.activeElement) ||
            document.activeElement?.contains(alertBanner),
        ).toBe(true);
      });
      expect(scrollSpy).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
