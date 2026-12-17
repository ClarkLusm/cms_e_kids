export const QUIZ_DRAFT_ENDPOINT = '/admin/quiz-drafts';

export const QUIZ_STATUSES = ['draft', 'in_review', 'approved', 'published'] as const;
export type QuizStatus = (typeof QUIZ_STATUSES)[number];
export type QuizTransition = 'submit' | 'return' | 'approve' | 'publish';

export interface QuizIssue {
  row?: number;
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface QuizDraftChanges {
  expectedRevision: number;
  lessonId: string | null;
  quizType: string;
  prompt: string;
  sortOrder: number;
  content: Record<string, unknown>;
}

export interface QuizDraft extends Omit<QuizDraftChanges, 'expectedRevision'> {
  id: string;
  draftKey: string;
  lessonKey: string;
  revision: number;
  status: QuizStatus;
  issues?: QuizIssue[];
  reviewNote?: string | null;
  publishedQuizId?: string | null;
}

export interface QuizImportPreview {
  fingerprint: string;
  total: number;
  errorCount: number;
  warningCount: number;
  issues: QuizIssue[];
}

export interface QuizDraftApi {
  list(page: number, limit: number, status?: QuizStatus): Promise<{ data: QuizDraft[]; total: number }>;
  get(id: string): Promise<QuizDraft>;
  preview(source: Record<string, unknown>): Promise<QuizImportPreview>;
  import(source: Record<string, unknown>, fingerprint: string, idempotencyKey: string):
    Promise<{ batchId: string; createdCount: number }>;
  edit(id: string, changes: QuizDraftChanges): Promise<QuizDraft>;
  transition(id: string, action: QuizTransition, revision: number, note?: string): Promise<QuizDraft>;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isSafeCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isIssue(value: unknown): value is QuizIssue {
  return isObject(value) && typeof value.path === 'string' && isText(value.message) &&
    (value.severity === 'error' || value.severity === 'warning') &&
    (value.row === undefined || isSafeCount(value.row));
}

export function isQuizDraft(value: unknown): value is QuizDraft {
  return isObject(value) && isText(value.id) && isText(value.draftKey) &&
    typeof value.lessonKey === 'string' && (value.lessonId === null || isText(value.lessonId)) &&
    isText(value.quizType) && typeof value.prompt === 'string' && isSafeCount(value.sortOrder) &&
    isObject(value.content) && isSafeCount(value.revision) &&
    QUIZ_STATUSES.some((state) => state === value.status) &&
    (value.issues === undefined || (Array.isArray(value.issues) && value.issues.every(isIssue))) &&
    (value.reviewNote == null || typeof value.reviewNote === 'string') &&
    (value.publishedQuizId == null || isText(value.publishedQuizId));
}

export function isImportPreview(value: unknown): value is QuizImportPreview {
  return isObject(value) && isText(value.fingerprint) && isSafeCount(value.total) &&
    isSafeCount(value.errorCount) && isSafeCount(value.warningCount) &&
    Array.isArray(value.issues) && value.issues.every(isIssue);
}
