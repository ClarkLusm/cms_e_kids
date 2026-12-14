import { useId, useMemo, useState } from 'react';

export type StoryPreviewKind = 'character' | 'episode' | 'boss';
type Obj = Record<string, unknown>;
const MAX_STEPS = 60;
const MAX_ITEMS = 12;
const MAX_JSON = 256 * 1024;

const object = (value: unknown): Obj | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Obj : null;
const string = (value: unknown) => typeof value === 'string' ? value : '';
const text = (value: unknown) => {
  const raw = string(value);
  return raw.length > 500 ? raw.slice(0, 500) + '…' : raw;
};
const items = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

function Line({ value }: { value: unknown }) {
  const line = object(value);
  if (!line) return <>{text(value) || 'Chưa có lời thoại.'}</>;
  return <>
    {text(line.speaker) && <strong>{text(line.speaker)}: </strong>}
    {text(line.en) || 'Chưa có lời thoại tiếng Anh.'}
    {text(line.vi) && <><br /><span lang="vi">{text(line.vi)}</span></>}
  </>;
}

function Lines({ value }: { value: unknown }) {
  const lines = items(value);
  if (lines.length === 0) return <p>Chưa có lời thoại.</p>;
  return <ul>
    {lines.slice(0, MAX_ITEMS).map((line, index) => <li key={index}><Line value={line} /></li>)}
    {lines.length > MAX_ITEMS && <li>Chỉ hiển thị {MAX_ITEMS} dòng đầu.</li>}
  </ul>;
}

function EpisodePreview({ data }: { data: Obj }) {
  const nodes = object(data.nodes) ?? {};
  const start = string(data.startNode);
  const active = new Set<string>();
  const checked = new Set<string>();
  const order: { id: string; node: Obj }[] = [];
  const notices = new Set<string>();
  const walk = (id: string, from?: string) => {
    if (active.has(id)) {
      notices.add(`Có vòng lặp tại bước “${text(id)}”.`);
      return;
    }
    if (checked.has(id)) return;
    if (order.length + active.size >= MAX_STEPS) {
      notices.add(`Chỉ hiển thị ${MAX_STEPS} bước đầu.`);
      return;
    }
    const node = id && Object.hasOwn(nodes, id) ? object(nodes[id]) : null;
    if (!node) {
      notices.add(from === undefined
        ? 'Chưa tìm thấy bước bắt đầu trong nodes.'
        : `Bước “${text(from)}” trỏ tới bước không tồn tại: ${text(id) || '(trống)'}.`);
      return;
    }
    active.add(id);
    if (node.type === 'dialog' || node.type === 'game') walk(string(node.next), id);
    if (node.type === 'choice') {
      const options = items(node.options);
      if (options.length > MAX_ITEMS) notices.add(`Chỉ hiển thị ${MAX_ITEMS} lựa chọn đầu mỗi bước.`);
      for (const option of options.slice(0, MAX_ITEMS).reverse()) walk(string(object(option)?.next), id);
    }
    active.delete(id);
    checked.add(id);
    order.push({ id, node });
  };
  walk(start);
  order.reverse();

  return <>
    <h4>{text(data.title) || 'Tập truyện chưa có tiêu đề'}</h4>
    <p>Nhân vật: {text(data.characterId) || 'Chưa chọn'}. Tập: {typeof data.episode === 'number' ? data.episode : 'Chưa đặt'}. Bắt đầu: {text(start) || 'Chưa chọn'}.</p>
    {notices.size > 0 && <ul aria-label="Lưu ý bản xem trước">
      {Array.from(notices).map((notice) => <li key={notice}>{notice}</li>)}
    </ul>}
    {order.length > 0 && <ol aria-label="Các bước từ đầu tập">
      {order.map(({ id, node }) => <li key={id}>
        <strong>{text(id)}</strong>
        {node.type === 'dialog' && <>
          <p>Lời thoại</p><Lines value={node.lines} /><p>Tiếp: {text(node.next) || 'Chưa chỉ định'}</p>
        </>}
        {node.type === 'choice' && <>
          <p>Lựa chọn</p>
          {node.prompt != null && <p><Line value={node.prompt} /></p>}
          <ol>{items(node.options).slice(0, MAX_ITEMS).map((option, index) => <li key={index}>
            <Line value={option} /> → {text(object(option)?.next) || 'Chưa chỉ định'}
          </li>)}</ol>
        </>}
        {node.type === 'game' && <>
          <p>Trò chơi: {text(node.gameId) || 'Chưa chọn'}{text(node.bossId) && ` · Boss: ${text(node.bossId)}`}</p>
          {node.intro != null && <p><Line value={node.intro} /></p>}
          <p>Tiếp: {text(node.next) || 'Chưa chỉ định'}</p>
        </>}
        {node.type === 'reward' && <>
          <p>Sao thưởng: {typeof node.stars === 'number' ? node.stars : 'Chưa đặt'}</p>
          {node.lines != null && <Lines value={node.lines} />}
        </>}
        {node.type !== 'dialog' && node.type !== 'choice' && node.type !== 'game' && node.type !== 'reward' && <p>Loại bước chưa hỗ trợ: {text(node.type) || '(trống)'}</p>}
      </li>)}
    </ol>}
  </>;
}

export function StoryContentPreview({ kind, value }: { kind: StoryPreviewKind; value: unknown }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const result = useMemo(() => {
    if (!open) return null;
    const raw = string(value);
    if (raw.length > MAX_JSON) return { error: 'JSON quá dài để xem trước.' };
    if (!raw.trim()) return { error: 'Nhập JSON để xem trước.' };
    try {
      const data = object(JSON.parse(raw));
      return data ? { data } : { error: 'Xem trước cần một đối tượng JSON.' };
    } catch {
      return { error: 'JSON chưa đúng cú pháp.' };
    }
  }, [open, value]);
  const data = result?.data;
  const characterLines = object(data?.lines);
  return <section>
    <button type="button" className="cms-btn-secondary" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {open ? 'Đóng xem trước' : 'Xem trước'}
    </button>
    <div id={id} hidden={!open} style={{ overflowWrap: 'anywhere' }}>
      <p>Bản đang soạn, chưa lưu. Dùng “Kiểm tra” để kiểm tra với máy chủ.</p>
      {result?.error && <p role="status">{result.error}</p>}
      {data && kind === 'episode' && <EpisodePreview data={data} />}
      {data && kind !== 'episode' && <h4>{text(data.name) || 'Chưa có tên'}</h4>}
      {data && kind === 'character' && <>
        <p>{text(data.intro)}</p>
        <h5>Chào hỏi</h5><Lines value={characterLines?.hello} />
        <h5>Cổ vũ</h5><Lines value={characterLines?.cheer} />
        <h5>Động viên</h5><Lines value={characterLines?.oops} />
        {characterLines?.bye != null && <><h5>Tạm biệt</h5><Lines value={characterLines.bye} /></>}
      </>}
      {data && kind === 'boss' && <>
        <h5>Lời thách đấu</h5><Lines value={data.taunts} />
        <h5>Phản ứng</h5><Lines value={data.hurtLines} />
        <h5>Kết thúc thử thách</h5><p>{text(data.defeatLine) || 'Chưa có lời thoại.'}</p>
      </>}
    </div>
  </section>;
}
