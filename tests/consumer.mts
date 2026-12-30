// Typecheck only. The web side-effect bundle must not be run in Node.
import {
  assertDate, assertId, assertTodoText, parseDocument, readTodoFile,
  syncDiaryProjection, insertProjectionUnderHeading, renderWikilinkProjection,
  type DiarySyncResult, type TodoIssue, type ParsedDocument,
} from 'dsh-obsidian-todo';
import host, { apply, inject, name } from 'dsh-obsidian-todo/host';
import 'dsh-obsidian-todo/client';

const hostContract: typeof host = { apply, inject, name };
const input: unknown = '# fixture';
assertTodoText(input);
const doc: ParsedDocument = parseDocument(input);
const date: string = assertDate('2026-01-31');
const id: string = assertId('td-20260131-abcdef');
const first: TodoIssue | undefined = doc.issues[0];
const kept: boolean | undefined = first?.protected;
const block = renderWikilinkProjection({ noteName: 'test', source: doc, date });
const preview: string | null = insertProjectionUnderHeading('', block);
const result: Promise<DiarySyncResult> = syncDiaryProjection({
  todoFile: 'a.md', diaryFile: 'b.md', date, write: false, lockTimeoutMs: 100,
});
result.then((r) => {
  const mode: 'replaced' | 'appended' | 'unchanged' | 'inserted-under-heading' = r.mode;
  const backup: string | null = r.backup;
  const original: string = r.revisionBefore;
  const after: string | undefined = r.revisionAfter;
  return [mode, backup, original, after];
});
void readTodoFile('a.md', { fsImpl: undefined });
// @ts-expect-error never coerce a string into write permission
void syncDiaryProjection({ todoFile: 'a.md', diaryFile: 'b.md', write: 'false' });
// @ts-expect-error both paths are required
void syncDiaryProjection({ diaryFile: 'b.md' });
