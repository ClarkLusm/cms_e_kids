import { isObject } from '../api/quizDraftApi';

export const MAX_QUIZ_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_QUIZ_PACKAGE_ROWS = 1000;
export const QUIZ_AUTHORING_SCHEMA = 'e-kids.quiz-authoring.v1';

async function fileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp đã chọn.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Không thể đọc tệp đã chọn.'));
    };
    reader.readAsText(file, 'utf-8');
  });
}

/** Structural root checks only; individual rows are checked by the read-only server preview. */
export async function readQuizPackage(file: File): Promise<Record<string, unknown>> {
  if (!file.size || !file.name.toLowerCase().endsWith('.json')) {
    throw new Error('Chọn một tệp JSON không rỗng.');
  }
  if (file.size > MAX_QUIZ_FILE_BYTES) throw new Error('Tệp vượt giới hạn 2 MiB.');
  const text = await fileText(file);
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch {
    throw new Error('Tệp không phải JSON hợp lệ.');
  }
  if (!isObject(value) || value.schema_version !== QUIZ_AUTHORING_SCHEMA || !Array.isArray(value.questions)) {
    throw new Error('Sai định dạng. Chọn gói e-kids.quiz-authoring.v1 có danh sách questions.');
  }
  if (!value.questions.length || value.questions.length > MAX_QUIZ_PACKAGE_ROWS) {
    throw new Error('Mỗi tệp phải có từ 1 đến 1.000 câu hỏi.');
  }
  // Leave room for the API body wrapper, fingerprint and idempotency key as well as the raw file.
  if (new TextEncoder().encode(JSON.stringify({ package: value })).length > MAX_QUIZ_FILE_BYTES - 512) {
    throw new Error('Nội dung tệp vượt giới hạn gửi 2 MiB.');
  }
  return value;
}

type MappingKind = 'art' | 'audio' | 'lessons';

function boundHttps(raw: unknown, label: string): string | undefined {
  if (raw === null || raw === '') return undefined;
  if (typeof raw !== 'string' || raw !== raw.trim() || !/^https:\/\//iu.test(raw) || /\s/u.test(raw)) {
    throw new Error(`${label}: cần URL HTTPS hợp lệ hoặc để trống.`);
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new Error();
    return raw;
  } catch {
    throw new Error(`${label}: URL HTTPS không hợp lệ hoặc có thông tin đăng nhập.`);
  }
}

function mappingKey(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() ||
    [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) || value.length > 200) {
    throw new Error(`${label}: mã phải là chuỗi hợp lệ.`);
  }
  return value;
}

function lessonId(value: unknown, label: string): string | undefined {
  if (value === null || value === '') return undefined;
  return mappingKey(value, label);
}

function dictionary(value: unknown, label: string, reader: (value: unknown, label: string) => string | undefined): Map<string, string> {
  if (!isObject(value)) throw new Error(`${label}: cần đối tượng mã → giá trị.`);
  const entries = Object.entries(value);
  if (entries.length > 5_000) throw new Error(`${label}: quá 5.000 dòng ánh xạ.`);
  const result = new Map<string, string>();
  for (const [key, item] of entries) {
    mappingKey(key, label);
    const parsed = reader(item, `${label} · ${key}`);
    if (parsed) result.set(key, parsed);
  }
  return result;
}

async function readQuizMapping(file: File, kind: 'ảnh' | 'âm thanh' | 'bài học') {
  if (!file.size || file.size > MAX_QUIZ_FILE_BYTES || !file.name.toLowerCase().endsWith('.json')) {
    throw new Error(`Tệp ánh xạ ${kind} phải là JSON không rỗng và tối đa 2 MiB.`);
  }
  let value: unknown;
  try { value = JSON.parse((await fileText(file)).replace(/^\uFEFF/u, '')); }
  catch { throw new Error(`Tệp ánh xạ ${kind} không phải JSON hợp lệ.`); }
  if (!isObject(value)) throw new Error(`Tệp ánh xạ ${kind} phải là một đối tượng JSON.`);
  return value;
}

export interface QuizBindingSummary {
  imageRefs: number;
  audioRefs: number;
  lessonRows: number;
}

export async function bindQuizPackage(
  source: Record<string, unknown>,
  files: Partial<Record<MappingKind, File>>,
): Promise<{ source: Record<string, unknown>; bound: QuizBindingSummary }> {
  const summary = { imageRefs: 0, audioRefs: 0, lessonRows: 0 };
  if (!files.art && !files.audio && !files.lessons) return { source, bound: summary };
  const art = new Map<string, string>();
  let audio = new Map<string, string>();
  let lessons = new Map<string, string>();
  let lessonByDraft = new Map<string, string>();
  if (files.art) {
    const map = await readQuizMapping(files.art, 'ảnh');
    const rows = Array.isArray(map.assets) ? map.assets : map.uploads;
    if (!Array.isArray(rows) || rows.length > 5_000) throw new Error('Ánh xạ ảnh cần danh sách assets hoặc uploads.');
    const seen = new Set<string>();
    for (const row of rows) {
      if (!isObject(row)) throw new Error('Ánh xạ ảnh: mục không phải đối tượng.');
      const key = mappingKey(row.asset_id, 'Ánh xạ ảnh');
      if (seen.has(key)) throw new Error(`Ánh xạ ảnh: trùng mã ${key}.`);
      seen.add(key);
      if (row.scope === 'design_only' || row.scope === 'design_only_conditional') continue;
      const href = boundHttps(row.url, `Ảnh · ${key}`);
      if (href) art.set(key, href);
    }
  }
  if (files.audio) {
    const map = await readQuizMapping(files.audio, 'âm thanh');
    audio = dictionary(Object.hasOwn(map, 'audio') ? map.audio : map, 'Âm thanh', boundHttps);
  }
  if (files.lessons) {
    const map = await readQuizMapping(files.lessons, 'bài học');
    if (!Object.hasOwn(map, 'lessons') && !Object.hasOwn(map, 'lesson_ids_by_draft')) {
      throw new Error('Ánh xạ bài học cần lessons hoặc lesson_ids_by_draft.');
    }
    if (Object.hasOwn(map, 'lessons')) lessons = dictionary(map.lessons, 'Nhóm bài học', lessonId);
    if (Object.hasOwn(map, 'lesson_ids_by_draft')) {
      lessonByDraft = dictionary(map.lesson_ids_by_draft, 'Bài học theo câu', lessonId);
    }
  }
  if (!Array.isArray(source.questions)) throw new Error('Gói không có danh sách câu hỏi.');

  function bind(value: unknown, depth = 0): unknown {
    if (depth > 64) throw new Error('Nội dung câu hỏi lồng quá sâu.');
    if (Array.isArray(value)) return value.map((item) => bind(item, depth + 1));
    if (!isObject(value)) return value;
    const keys = Object.keys(value);
    if (keys.length === 1 && typeof value.$asset === 'string') {
      const href = art.get(value.$asset);
      if (href) { summary.imageRefs += 1; return href; }
      return value;
    }
    if (keys.length === 1 && typeof value.$audio === 'string') {
      const href = audio.get(value.$audio);
      if (href) { summary.audioRefs += 1; return href; }
      return value;
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, bind(item, depth + 1)]));
  }

  const questions = source.questions.map((row: unknown) => {
    // Preview must diagnose malformed rows. Do not convert or launder them.
    if (!isObject(row) || !isObject(row.content)) return row;
    const target = (typeof row.draft_key === 'string' ? lessonByDraft.get(row.draft_key) : undefined) ??
      (typeof row.lesson_key === 'string' ? lessons.get(row.lesson_key) : undefined);
    if (target) summary.lessonRows += 1;
    return { ...row, content: bind(row.content), ...(target ? { lesson_id: target } : {}) };
  });
  const pending = { ...source, questions };
  if (new TextEncoder().encode(JSON.stringify({ package: pending })).length > MAX_QUIZ_FILE_BYTES - 512) {
    throw new Error('Gói sau khi gắn ánh xạ vượt giới hạn gửi 2 MiB.');
  }
  return { source: pending, bound: summary };
}
