import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ErrorCodes,
  TodoError,
  addDays,
  assertId,
  dateToUtcMs,
  daysBetween,
  formatLocalDate,
  generateId,
  idDate,
  isValidDate,
  isValidId,
  todayLocal,
} from '../src/index.js';

test('date validation accepts real calendar dates and rejects impossible ones', () => {
  assert.equal(isValidDate('2026-01-31'), true);
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-29'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('2026-04-31'), false);
  assert.equal(isValidDate('2026-1-1'), false);
  assert.equal(isValidDate('2026-01-01T10:00:00'), false);
  assert.equal(isValidDate(20260101), false);
  assert.equal(isValidDate(null), false);
});

test('local date formatting and UTC calendar math are stable', () => {
  const date = new Date(2026, 0, 5, 23, 59, 59);
  assert.equal(formatLocalDate(date), '2026-01-05');
  assert.equal(todayLocal(date), '2026-01-05');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-28', 2), '2024-03-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
  assert.equal(daysBetween('2026-01-31', '2026-01-01'), -30);
  assert.equal(dateToUtcMs('1970-01-01'), 0);
  assert.throws(() => addDays('2026-01-01', 1.5), TodoError);
});

test('id format validation is strict', () => {
  assert.equal(isValidId('td-20260131-abc123'), true);
  assert.equal(isValidId('td-20260131-000000'), true);
  assert.equal(isValidId('td-20261340-abc123'), false);
  assert.equal(isValidId('td-20260131-abc12'), false);
  assert.equal(isValidId('td-20260131-ABC123'), false);
  assert.equal(isValidId('xx-20260131-abc123'), false);
  assert.equal(isValidId('td-20260131-abc123 '), false);
  assert.equal(isValidId(null), false);
  assert.throws(() => assertId('nope'), (error) => error instanceof TodoError && error.code === ErrorCodes.VALIDATION_ERROR);
  assert.equal(idDate('td-20260131-abc123'), '2026-01-31');
});

test('generateId: format, deterministic date and uniqueness over many draws', () => {
  const now = new Date(2026, 0, 31, 12, 0, 0);
  const id = generateId({ now });
  assert.match(id, /^td-20260131-[0-9a-z]{6}$/);
  assert.equal(isValidId(id), true);
  const ids = new Set();
  for (let i = 0; i < 500; i += 1) {
    const generated = generateId({ now });
    assert.equal(isValidId(generated), true);
    ids.add(generated);
  }
  assert.equal(ids.size, 500);
});

test('generateId retries collisions from the injected random source', () => {
  const bytes = [
    new Uint8Array([0, 0, 0, 0, 0, 0]), // 000000 (0 % 36 = 0)
    new Uint8Array([1, 1, 1, 1, 1, 1]), // 111111
  ];
  let calls = 0;
  const taken = new Set(['td-20260131-000000']);
  const id = generateId({
    now: new Date(2026, 0, 31),
    randomBytes: () => bytes[calls++],
    isTaken: (candidate) => taken.has(candidate),
  });
  assert.equal(id, 'td-20260131-111111');
  assert.equal(calls, 2);
});

test('generateId gives up after maxAttempts instead of looping forever', () => {
  assert.throws(
    () => generateId({ now: new Date(2026, 0, 31), randomBytes: () => new Uint8Array(6), isTaken: () => true, maxAttempts: 3 }),
    (error) => error instanceof TodoError && error.code === ErrorCodes.IO_ERROR,
  );
  assert.throws(
    () => generateId({ now: new Date(2026, 0, 31), randomBytes: () => new Uint8Array(2) }),
    (error) => error instanceof TodoError && error.code === ErrorCodes.IO_ERROR,
  );
});
