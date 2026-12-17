import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CmsApiClient } from '../../api/cmsApiClient';
import { ApiErrorBanner } from '../../components/ApiErrorBanner';
import { CmsEntityCrudScreen } from '../CmsEntityCrudScreen';
import type { CmsColumnConfig, CmsFieldConfig, CmsRecord } from '../types';

interface ClassRecord extends CmsRecord {
  id: string;
  name: string;
  description?: string | null;
  ageMin?: number | null;
  sortOrder?: number;
}

interface TopicRecord extends CmsRecord {
  id: string;
  name: string;
  classId: string;
  sortOrder?: number;
  isActive: boolean;
}

interface LessonRecord extends CmsRecord {
  id: string;
  title: string;
  topicId: string;
  isPublished: boolean;
  sortOrder?: number;
}

interface CharacterRecord extends CmsRecord {
  id: string;
  name?: string;
  sortOrder?: number;
  dataJson: Record<string, unknown>;
}

type MockOverrides = {
  list?: ReturnType<typeof vi.fn>;
  get?: ReturnType<typeof vi.fn>;
  create?: ReturnType<typeof vi.fn>;
  update?: ReturnType<typeof vi.fn>;
  softDelete?: ReturnType<typeof vi.fn>;
  validate?: ReturnType<typeof vi.fn>;
};

function createMockApiClient(overrides?: MockOverrides): CmsApiClient {
  return {
    list: (overrides?.list ?? vi.fn().mockResolvedValue([])) as unknown as CmsApiClient['list'],
    get: (overrides?.get ??
      vi.fn().mockRejectedValue({
        status: 404,
        kind: 'not_found',
        title: 'Không tìm thấy tài nguyên',
        messages: ['Not found'],
      })) as unknown as CmsApiClient['get'],
    create: (overrides?.create ??
      vi.fn().mockResolvedValue({ id: 'new-1' })) as unknown as CmsApiClient['create'],
    update: (overrides?.update ??
      vi.fn().mockResolvedValue({ id: '1' })) as unknown as CmsApiClient['update'],
    softDelete: (overrides?.softDelete ??
      vi.fn().mockResolvedValue({
        deleted: true,
        deletedAt: 1700000005000,
      })) as unknown as CmsApiClient['softDelete'],
    validate: (overrides?.validate ??
      vi.fn().mockResolvedValue({
        valid: true,
        issues: [],
      })) as unknown as CmsApiClient['validate'],
  };
}

const classColumns: CmsColumnConfig<ClassRecord>[] = [
  { key: 'id', label: 'Mã lớp' },
  { key: 'name', label: 'Tên lớp' },
  { key: 'ageMin', label: 'Tuổi tối thiểu' },
];

const classFields: CmsFieldConfig[] = [
  { name: 'id', label: 'Mã lớp', type: 'text', required: true, nullable: false, readOnlyOnEdit: true },
  { name: 'name', label: 'Tên lớp', type: 'text', required: true, nullable: false },
  { name: 'description', label: 'Mô tả', type: 'textarea', nullable: true, helperText: 'Mô tả ngắn về lớp học' },
  { name: 'ageMin', label: 'Tuổi tối thiểu', type: 'number', nullable: true },
  { name: 'sortOrder', label: 'Thứ tự', type: 'number', nullable: false, defaultValue: 1 },
];

const topicColumns: CmsColumnConfig<TopicRecord>[] = [
  { key: 'id', label: 'Mã chủ đề' },
  { key: 'name', label: 'Tên chủ đề' },
];

const topicFields: CmsFieldConfig[] = [
  { name: 'id', label: 'Mã chủ đề', type: 'text', required: true, readOnlyOnEdit: true },
  { name: 'name', label: 'Tên chủ đề', type: 'text', required: true },
  { name: 'classId', label: 'Lớp học', type: 'text', required: true },
  { name: 'isActive', label: 'Kích hoạt', type: 'boolean', defaultValue: true },
];

const lessonColumns: CmsColumnConfig<LessonRecord>[] = [
  { key: 'id', label: 'Mã bài học' },
  { key: 'title', label: 'Tiêu đề' },
];

const lessonFields: CmsFieldConfig[] = [
  { name: 'id', label: 'Mã bài học', type: 'text', required: true, readOnlyOnEdit: true },
  { name: 'title', label: 'Tiêu đề', type: 'text', required: true },
  { name: 'topicId', label: 'Chủ đề', type: 'text', required: true },
  { name: 'isPublished', label: 'Xuất bản', type: 'boolean', defaultValue: true },
];

const characterColumns: CmsColumnConfig<CharacterRecord>[] = [
  { key: 'id', label: 'Mã nhân vật' },
  { key: 'sortOrder', label: 'Thứ tự' },
];

const characterFields: CmsFieldConfig[] = [
  { name: 'id', label: 'Mã nhân vật', type: 'text', required: true, readOnlyOnEdit: true },
  { name: 'sortOrder', label: 'Thứ tự', type: 'number', defaultValue: 0 },
  {
    name: 'dataJson',
    label: 'Dữ liệu nhân vật (JSON)',
    type: 'json',
    required: true,
    helperText: 'Nhập JSON định nghĩa nhân vật',
    supportsRemoteValidate: true,
  },
];

describe('CmsEntityCrudScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('closes an unsaved form when write permission changes, without submitting it', async () => {
    const api = createMockApiClient();
    const user = userEvent.setup();
    const panel = (canWrite: boolean) => <CmsEntityCrudScreen<ClassRecord>
      title="Lớp học" endpoint="/classes" apiClient={api}
      columns={classColumns} fields={classFields} canWrite={canWrite}
    />;
    const { rerender } = render(panel(true));
    await user.click(await screen.findByRole('button', {name: 'Tạo mới'}));
    fireEvent.change(screen.getByLabelText(/Mã lớp/), {target: {value: 'draft'}});
    rerender(panel(false));
    expect(await screen.findByText('Quyền chỉnh sửa đã thay đổi. Bản đang soạn chưa được lưu.')).toBeVisible();
    expect(screen.queryByRole('button', {name: 'Lưu'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Tạo mới'})).not.toBeInTheDocument();
    rerender(panel(true));
    expect(screen.getByRole('button', {name: 'Tạo mới'})).toBeVisible();
    expect(screen.queryByRole('button', {name: 'Lưu'})).not.toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it('A1: /lessons không hỗ trợ soft-delete nên không hiện nút Ẩn và không gọi softDelete; /characters gọi softDelete và hiển thị lỗi 409 khi còn tập sử dụng', async () => {
    const user = userEvent.setup();
    const lessonSoftDelete = vi.fn();
    const lessonApi = createMockApiClient({
      list: vi.fn().mockResolvedValue([
        { id: 'lesson_1', title: 'Bài 1', topicId: 'topic_1', isPublished: true },
      ]),
      softDelete: lessonSoftDelete,
    });

    const { unmount: unmountSoft } = render(
      <CmsEntityCrudScreen<LessonRecord>
        title="Bài học"
        endpoint="/lessons"
        apiClient={lessonApi}
        columns={lessonColumns}
        fields={lessonFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'patch-deletedAt' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Bài 1')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Ẩn/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hiện mục đã ẩn')).not.toBeInTheDocument();
    expect(lessonSoftDelete).not.toHaveBeenCalled();
    unmountSoft();

    const { unmount: unmountNone } = render(
      <CmsEntityCrudScreen<LessonRecord>
        title="Bài học"
        endpoint="/lessons"
        apiClient={lessonApi}
        columns={lessonColumns}
        fields={lessonFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'none' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Bài 1')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Ẩn/ })).not.toBeInTheDocument();
    expect(lessonSoftDelete).not.toHaveBeenCalled();
    unmountNone();

    const characterSoftDelete = vi
      .fn()
      .mockRejectedValueOnce({
        status: 409,
        kind: 'conflict',
        title: 'Xung đột dữ liệu',
        messages: ['Character is still used by story episode(s): ep_01'],
      })
      .mockResolvedValueOnce({
        deleted: true,
        deletedAt: 1700000010000,
      });

    const characterList = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 'pip', sortOrder: 1, dataJson: { id: 'pip', name: 'Pip' }, deletedAt: null },
      ])
      .mockResolvedValueOnce([]);

    const characterApi = createMockApiClient({
      list: characterList,
      softDelete: characterSoftDelete,
    });

    render(
      <CmsEntityCrudScreen<CharacterRecord>
        title="Nhân vật"
        endpoint="/characters"
        apiClient={characterApi}
        columns={characterColumns}
        fields={characterFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'resave-dataJson' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('pip')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Ẩn pip' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận ẩn pip' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(characterSoftDelete).toHaveBeenCalledWith('/characters', 'pip');
    expect(screen.getByText('Xung đột dữ liệu')).toBeInTheDocument();
    expect(
      screen.getByText('Character is still used by story episode(s): ep_01'),
    ).toBeInTheDocument();

    // Retry succeeds and shows status banner
    await user.click(screen.getByRole('button', { name: 'Ẩn pip' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận ẩn pip' }));

    await waitFor(() => {
      expect(characterSoftDelete).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Đã ẩn mục đã chọn.');
  });

  it('A2: /lessons ẩn/khôi phục bằng PATCH isPublished (không dùng isActive) và /characters khôi phục bằng PATCH resave-dataJson', async () => {
    const user = userEvent.setup();
    const lessonUpdate = vi.fn().mockResolvedValue({ id: 'lesson_1', isPublished: false });
    const lessonList = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 'lesson_1', title: 'Chào hỏi', topicId: 'topic_1', isPublished: true },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'lesson_1', title: 'Chào hỏi', topicId: 'topic_1', isPublished: false },
      ])
      .mockResolvedValueOnce([
        { id: 'lesson_1', title: 'Chào hỏi', topicId: 'topic_1', isPublished: true },
      ]);

    const lessonApi = createMockApiClient({
      list: lessonList,
      update: lessonUpdate,
    });

    const { unmount } = render(
      <CmsEntityCrudScreen<LessonRecord>
        title="Bài học"
        endpoint="/lessons"
        apiClient={lessonApi}
        columns={lessonColumns}
        fields={lessonFields}
        canWrite={true}
        canHide={true}
        hideConfig={{
          mode: 'patch-field',
          field: 'isPublished',
          hiddenValue: false,
          activeValue: true,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Chào hỏi')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Ẩn Chào hỏi' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận ẩn Chào hỏi' }));

    await waitFor(() => {
      expect(lessonUpdate).toHaveBeenCalledWith('/lessons', 'lesson_1', { isPublished: false });
    });
    expect(lessonUpdate).not.toHaveBeenCalledWith(
      '/lessons',
      'lesson_1',
      expect.objectContaining({ isActive: false }),
    );

    await user.click(screen.getByLabelText('Hiện mục đã ẩn'));

    await waitFor(() => {
      expect(screen.getByText('Đã ẩn')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Khôi phục Chào hỏi' }));

    await waitFor(() => {
      expect(lessonUpdate).toHaveBeenCalledWith('/lessons', 'lesson_1', { isPublished: true });
    });
    expect(screen.getByRole('status')).toHaveTextContent('Đã khôi phục mục đã chọn.');
    unmount();

    // /characters restore via resave-dataJson
    const charUpdate = vi.fn().mockResolvedValue({ id: 'pip', deletedAt: null });
    const charRecord: CharacterRecord = {
      id: 'pip',
      sortOrder: 3,
      dataJson: { id: 'pip', name: 'Pip', traits: ['brave'] },
      deletedAt: 1700000099000,
    };
    const charList = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([charRecord])
      .mockResolvedValueOnce([{ ...charRecord, deletedAt: null }]);

    const charApi = createMockApiClient({
      list: charList,
      update: charUpdate,
    });

    render(
      <CmsEntityCrudScreen<CharacterRecord>
        title="Nhân vật"
        endpoint="/characters"
        apiClient={charApi}
        columns={characterColumns}
        fields={characterFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'resave-dataJson' }}
      />,
    );

    await waitFor(() => {
      expect(charList).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByLabelText('Hiện mục đã ẩn'));

    await waitFor(() => {
      expect(screen.getByText('pip')).toBeInTheDocument();
    });
    expect(charList).toHaveBeenLastCalledWith('/characters', {
      limit: 21,
      offset: 0,
      includeDeleted: true,
    });

    await user.click(screen.getByRole('button', { name: 'Khôi phục pip' }));

    await waitFor(() => {
      expect(charUpdate).toHaveBeenCalledWith('/characters', 'pip', {
        id: 'pip',
        dataJson: { id: 'pip', name: 'Pip', traits: ['brave'] },
        sortOrder: 3,
      });
    });
  });

  it('A3: sửa /classes xóa trống description và ageMin gửi null trong PATCH và không gửi id bị readOnlyOnEdit', async () => {
    const user = userEvent.setup();
    const record: ClassRecord = {
      id: 'grade_1',
      name: 'Lớp 1',
      description: 'Mô tả cũ',
      ageMin: 6,
      sortOrder: 1,
      version: 4,
      updatedAt: 1700000000000,
      deletedAt: null,
    };

    const updateMock = vi.fn().mockResolvedValue({
      ...record,
      description: null,
      ageMin: null,
      version: 5,
    });
    const listMock = vi
      .fn()
      .mockResolvedValueOnce([record])
      .mockResolvedValueOnce([{ ...record, description: null, ageMin: null, version: 5 }]);

    const apiClient = createMockApiClient({
      list: listMock,
      update: updateMock,
    });

    render(
      <CmsEntityCrudScreen<ClassRecord>
        title="Lớp học"
        endpoint="/classes"
        apiClient={apiClient}
        columns={classColumns}
        fields={classFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'patch-deletedAt' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Lớp 1')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Sửa Lớp 1' }));

    // Edit metadata bar uses friendly Vietnamese labels (A16)
    const metadataBar = screen.getByLabelText('Thông tin đồng bộ');
    expect(within(metadataBar).getByText(/Mã bản ghi:/)).toBeInTheDocument();
    expect(within(metadataBar).getByText(/Phiên bản:/)).toBeInTheDocument();
    expect(within(metadataBar).getByText(/Cập nhật lúc:/)).toBeInTheDocument();
    expect(within(metadataBar).queryByText(/version:/)).not.toBeInTheDocument();
    expect(within(metadataBar).queryByText(/updatedAt:/)).not.toBeInTheDocument();

    expect(screen.getByLabelText(/Mã lớp/)).toBeDisabled();

    const descInput = screen.getByLabelText(/Mô tả/);
    const ageInput = screen.getByLabelText(/Tuổi tối thiểu/);
    await user.clear(descInput);
    await user.clear(ageInput);

    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith('/classes', 'grade_1', {
        name: 'Lớp 1',
        description: null,
        ageMin: null,
        sortOrder: 1,
      });
    });

    const sentPayload = updateMock.mock.calls[0][2] as Record<string, unknown>;
    expect('id' in sentPayload).toBe(false);
    expect(screen.getByRole('status')).toHaveTextContent('Đã lưu thành công.');
  });

  it('A4: tạo mới /classes kiểm GET :id chống ghi đè bản ghi trùng mã (409) và chỉ gọi create khi GET trả 404', async () => {
    const user = userEvent.setup();
    const getMock = vi
      .fn()
      .mockResolvedValueOnce({ id: 'grade_1', name: 'Lớp 1 cũ' })
      .mockRejectedValueOnce({
        status: 404,
        kind: 'not_found',
        title: 'Không tìm thấy tài nguyên',
        messages: ['Not found'],
      });

    const createMock = vi.fn().mockResolvedValue({
      id: 'grade_2',
      name: 'Lớp 2',
      sortOrder: 2,
    });

    const listMock = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'grade_2', name: 'Lớp 2', sortOrder: 2 }]);

    const apiClient = createMockApiClient({
      list: listMock,
      get: getMock,
      create: createMock,
    });

    render(
      <CmsEntityCrudScreen<ClassRecord>
        title="Lớp học"
        endpoint="/classes"
        apiClient={apiClient}
        columns={classColumns}
        fields={classFields}
        canWrite={true}
      />,
    );

    await waitFor(() => {
      expect(listMock).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole('button', { name: 'Tạo mới' }));

    const idInput = screen.getByLabelText(/Mã lớp/);
    const nameInput = screen.getByLabelText(/Tên lớp/);

    await user.type(idInput, 'grade_1');
    await user.type(nameInput, 'Lớp 1 mới');
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(getMock).toHaveBeenNthCalledWith(1, '/classes', 'grade_1');
    expect(createMock).not.toHaveBeenCalled();
    expect(screen.getByText('Mã bản ghi đã tồn tại')).toBeInTheDocument();
    expect(screen.getByText(/Mã "grade_1" đã tồn tại/)).toBeInTheDocument();

    // Change to non-existing ID -> GET returns 404 -> create succeeds
    await user.clear(idInput);
    await user.type(idInput, 'grade_2');
    await user.clear(nameInput);
    await user.type(nameInput, 'Lớp 2');
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(createMock).toHaveBeenCalledWith('/classes', {
        id: 'grade_2',
        name: 'Lớp 2',
        sortOrder: 1,
      });
    });
    expect(getMock).toHaveBeenNthCalledWith(2, '/classes', 'grade_2');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Đã lưu thành công.');
    });
  });

  it('A10: lọc mục ẩn trên /topics gửi isActive=true khi tắt checkbox; tìm kiếm gọi limit=500 offset=0 và tìm thấy bản ghi sau trang 1', async () => {
    const user = userEvent.setup();
    const listMock = vi
      .fn()
      // Initial page 1 (pageSize=2 => limit=3, offset=0)
      .mockResolvedValueOnce([
        { id: 't1', name: 'Động vật', classId: 'grade_1', isActive: true },
        { id: 't2', name: 'Màu sắc', classId: 'grade_1', isActive: true },
        { id: 't3', name: 'Trái cây', classId: 'grade_1', isActive: true },
      ])
      // Search request (limit=500, offset=0, isActive=true) returns all records including item beyond page 1
      .mockResolvedValueOnce([
        { id: 't1', name: 'Động vật', classId: 'grade_1', isActive: true },
        { id: 't2', name: 'Màu sắc', classId: 'grade_1', isActive: true },
        { id: 't3', name: 'Trái cây', classId: 'grade_1', isActive: true },
        { id: 't4', name: 'Gia đình', classId: 'grade_1', isActive: true },
      ]);

    const apiClient = createMockApiClient({ list: listMock });

    render(
      <CmsEntityCrudScreen<TopicRecord>
        title="Chủ đề"
        endpoint="/topics"
        apiClient={apiClient}
        columns={topicColumns}
        fields={topicFields}
        searchFields={['id', 'name']}
        pageSize={2}
        hideConfig={{
          mode: 'patch-field',
          field: 'isActive',
          hiddenValue: false,
          activeValue: true,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Động vật')).toBeInTheDocument();
    });
    expect(screen.getByText('Màu sắc')).toBeInTheDocument();
    expect(screen.queryByText('Gia đình')).not.toBeInTheDocument();
    expect(listMock).toHaveBeenNthCalledWith(1, '/topics', {
      limit: 3,
      offset: 0,
      isActive: true,
    });

    const searchInput = screen.getByLabelText('Tìm kiếm');
    await user.type(searchInput, 'gia đình');

    await waitFor(() => {
      expect(screen.getByText('Gia đình')).toBeInTheDocument();
    });
    expect(listMock).toHaveBeenNthCalledWith(2, '/topics', {
      limit: 500,
      offset: 0,
      isActive: true,
    });
    expect(screen.queryByText('Động vật')).not.toBeInTheDocument();
  });

  it('Mục 7: hiển thị cảnh báo khi tìm kiếm chạm trần 500 bản ghi', async () => {
    const user = userEvent.setup();
    const fiveHundredTopics: TopicRecord[] = Array.from({ length: 500 }, (_, idx) => ({
      id: `topic-${idx + 1}`,
      name: `Chủ đề ${idx + 1}`,
      classId: 'grade_1',
      isActive: true,
    }));

    const listMock = vi
      .fn()
      .mockResolvedValueOnce(fiveHundredTopics.slice(0, 2))
      .mockResolvedValueOnce(fiveHundredTopics);

    const apiClient = createMockApiClient({ list: listMock });

    render(
      <CmsEntityCrudScreen<TopicRecord>
        title="Chủ đề"
        endpoint="/topics"
        apiClient={apiClient}
        columns={topicColumns}
        fields={topicFields}
        searchFields={['name']}
        pageSize={2}
        canWrite={true}
        canHide={true}
        hideConfig={{
          mode: 'patch-field',
          field: 'isActive',
          hiddenValue: false,
          activeValue: true,
        }}
      />,
    );

    await screen.findByText('Chủ đề 1');
    expect(screen.queryByText(/500 bản ghi đầu tiên/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Tìm kiếm'), 'Chủ đề 499');

    expect(await screen.findByText(/500 bản ghi đầu tiên/i)).toBeInTheDocument();
    expect(screen.getByText('Chủ đề 499')).toBeInTheDocument();
  });

  it('A13: ApiErrorBanner hiển thị lỗi 400 kèm danh sách issues không lặp (400) (400) và chuẩn hóa lỗi mạng tiếng Anh', () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <ApiErrorBanner
        error={{
          status: 400,
          kind: 'validation',
          title: 'Dữ liệu không hợp lệ (400)',
          messages: ['name: Tên không được để trống', 'ageMin: Phải là số dương'],
        }}
        onDismiss={onDismiss}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Dữ liệu không hợp lệ (400)');
    expect(alert.textContent).not.toContain('(400) (400)');
    expect(screen.getByText('name: Tên không được để trống')).toBeInTheDocument();
    expect(screen.getByText('ageMin: Phải là số dương')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đóng thông báo lỗi' })).toBeInTheDocument();

    rerender(<ApiErrorBanner error={new TypeError('Failed to fetch')} onDismiss={onDismiss} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể kết nối tới máy chủ. Vui lòng thử lại sau.',
    );
    expect(screen.getByRole('alert').textContent).not.toContain('Failed to fetch');
  });

  it('A14: mặc định (không truyền canWrite/canHide) chỉ cho phép xem, không hiện nút Tạo mới, Sửa, Ẩn', async () => {
    const apiClient = createMockApiClient({
      list: vi.fn().mockResolvedValue([
        { id: 'grade_1', name: 'Lớp 1', ageMin: 6, deletedAt: null },
      ]),
    });

    render(
      <CmsEntityCrudScreen<ClassRecord>
        title="Lớp học"
        endpoint="/classes"
        apiClient={apiClient}
        columns={classColumns}
        fields={classFields}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'patch-deletedAt' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Lớp 1')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Tạo mới' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sửa/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ẩn/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Khôi phục/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải lại' })).toBeInTheDocument();
  });

  it('A16: nút dòng có aria-label kèm tên, input lỗi có aria-invalid/aria-describedby, JsonFieldInput báo lỗi tiếng Việt và gọi POST /characters/validate', async () => {
    const user = userEvent.setup();
    const validateMock = vi
      .fn()
      .mockResolvedValueOnce({
        valid: false,
        issues: ['Thiếu thuộc tính name trong dataJson'],
      })
      .mockResolvedValueOnce({
        valid: true,
        issues: [],
      });

    const classApi = createMockApiClient({
      list: vi.fn().mockResolvedValue([
        { id: 'grade_1', name: 'Lớp 1', ageMin: 6, deletedAt: null },
      ]),
    });

    const { unmount } = render(
      <CmsEntityCrudScreen<ClassRecord>
        title="Lớp học"
        endpoint="/classes"
        apiClient={classApi}
        columns={classColumns}
        fields={classFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'patch-deletedAt' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Lớp 1')).toBeInTheDocument();
    });

    // Row buttons include record label in aria-label
    expect(screen.getByRole('button', { name: 'Sửa Lớp 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ẩn Lớp 1' })).toBeInTheDocument();

    // Open create form and submit empty to verify aria-invalid + aria-describedby
    await user.click(screen.getByRole('button', { name: 'Tạo mới' }));
    await user.click(screen.getByRole('button', { name: 'Lưu' }));

    const idInput = screen.getByLabelText(/Mã lớp/);
    expect(idInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = idInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const errorEl = document.getElementById(describedBy!.split(' ')[0]);
    expect(errorEl).toHaveTextContent('Mã lớp là bắt buộc.');
    unmount();

    // JsonFieldInput Vietnamese syntax error + POST /characters/validate
    const charApi = createMockApiClient({
      list: vi.fn().mockResolvedValue([]),
      validate: validateMock,
    });

    render(
      <CmsEntityCrudScreen<CharacterRecord>
        title="Nhân vật"
        endpoint="/characters"
        validateEndpoint="/characters/validate"
        apiClient={charApi}
        columns={characterColumns}
        fields={characterFields}
        canWrite={true}
        canHide={true}
        hideConfig={{ mode: 'soft-delete', restoreMode: 'resave-dataJson' }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Tạo mới' }));

    const jsonTextarea = screen.getByLabelText('Dữ liệu nhân vật (JSON)');
    fireEvent.change(jsonTextarea, { target: { value: '{"id": "pip", ' } });

    expect(jsonTextarea).toHaveAttribute('aria-invalid', 'true');
    const jsonDescribedBy = jsonTextarea.getAttribute('aria-describedby') ?? '';
    const jsonErrorId = jsonDescribedBy.split(' ').find((id) => id.endsWith('-error'));
    expect(jsonErrorId).toBeTruthy();
    const jsonErrorEl = document.getElementById(jsonErrorId!);
    expect(jsonErrorEl).toHaveTextContent(
      'Nội dung JSON chưa đúng cú pháp. Vui lòng kiểm tra dấu ngoặc, dấu nháy kép và dấu phẩy.',
    );
    expect(jsonErrorEl?.textContent).not.toMatch(/Unexpected token|Expected property/i);

    // Fix JSON, format, and run remote validate -> POST /characters/validate
    fireEvent.change(jsonTextarea, { target: { value: '{"id":"pip","name":"Pip"}' } });
    expect(jsonTextarea).toHaveAttribute('aria-invalid', 'false');

    await user.click(screen.getByRole('button', { name: 'Định dạng JSON' }));
    expect(jsonTextarea).toHaveValue('{\n  "id": "pip",\n  "name": "Pip"\n}');

    await user.click(screen.getByRole('button', { name: 'Kiểm tra' }));

    await waitFor(() => {
      expect(screen.getByText('Thiếu thuộc tính name trong dataJson')).toBeInTheDocument();
    });
    expect(validateMock).toHaveBeenCalledWith(
      '/characters/validate',
      expect.objectContaining({ dataJson: { id: 'pip', name: 'Pip' } }),
    );

    await user.click(screen.getByRole('button', { name: 'Kiểm tra' }));
    await waitFor(() => {
      expect(screen.getByText('Hợp lệ')).toBeInTheDocument();
    });
  });
});
