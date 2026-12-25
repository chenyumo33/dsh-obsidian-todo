import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ErrorCodes,
  TodoError,
  classifyForDay,
  compareTasksForDay,
  getTodayView,
  isDueForDay,
  parseDocument,
} from '../src/index.js';

function todo(overrides) {
  return {
    id: 'td-20260131-aaaaaa',
    title: '任务',
    detail: '',
    completed: false,
    priority: null,
    created: null,
    start: null,
    scheduled: null,
    due: null,
    done: null,
    cancelled: null,
    ...overrides,
  };
}

test('getTodayView filters by scheduled<=date OR due<=date and excludes completed/future/undated', () => {
  const tasks = [
    todo({ id: 'td-20260131-aaaaaa', title: '计划今天', scheduled: '2026-01-31' }),
    todo({ id: 'td-20260131-bbbbbb', title: '截止昨天', due: '2026-01-30' }),
    todo({ id: 'td-20260131-cccccc', title: '计划未来但截止今天', scheduled: '2026-02-10', due: '2026-01-31' }),
    todo({ id: 'td-20260131-dddddd', title: '未来', due: '2026-02-01', scheduled: '2026-02-01' }),
    todo({ id: 'td-20260131-eeeeee', title: '无日期' }),
    todo({ id: 'td-20260131-ffffff', title: '已完成但逾期', completed: true, due: '2026-01-01' }),
    todo({ id: 'td-20260131-gggggg', title: '已完成计划今天', completed: true, scheduled: '2026-01-31' }),
  ];
  const view = getTodayView(tasks, '2026-01-31');
  assert.deepEqual(new Set(view.items.map((item) => item.title)), new Set(['计划今天', '截止昨天', '计划未来但截止今天']));
  assert.equal(view.items.length, 3);
  assert.equal(view.counts.total, 3);
  assert.equal(view.counts.overdue, 1);
  assert.equal(view.counts.today, 2);
  assert.equal(view.overdue[0].title, '截止昨天');
  assert.equal(view.overdue[0].status, 'overdue');
  assert.equal(view.overdue[0].overdueDays, 1);
  assert.equal(view.today.every((item) => item.status === 'today'), true);
  assert.equal(view.items.every((item) => !('line' in item) && !('endLine' in item)), true);
});

test('isDueForDay and classifyForDay use due as primary deadline when present', () => {
  const task = todo({ due: '2026-02-05', scheduled: '2026-01-20' });
  assert.equal(isDueForDay(task, '2026-01-31'), true);
  assert.deepEqual(classifyForDay(task, '2026-01-31'), { status: 'today', overdueDays: 0, sortDate: '2026-02-05' });
  const scheduledOnly = todo({ scheduled: '2026-01-20' });
  assert.equal(classifyForDay(scheduledOnly, '2026-01-31').status, 'overdue');
  assert.equal(classifyForDay(scheduledOnly, '2026-01-31').overdueDays, 11);
  const dueOnly = todo({ due: '2026-01-29' });
  assert.equal(classifyForDay(dueOnly, '2026-01-31').overdueDays, 2);
  const neither = todo({ scheduled: '2026-02-01' });
  assert.equal(isDueForDay(neither, '2026-01-31'), false);
});

test('getTodayView sorts overdue before today, then date, then priority, then id', () => {
  const tasks = [
    todo({ id: 'td-20260131-000001', title: '今日低', due: '2026-01-31', priority: 'low' }),
    todo({ id: 'td-20260131-000002', title: '今日高', due: '2026-01-31', priority: 'high' }),
    todo({ id: 'td-20260131-000003', title: '今日最高', due: '2026-01-31', priority: 'highest' }),
    todo({ id: 'td-20260131-000004', title: '逾期较早低优先', due: '2026-01-28', priority: 'low' }),
    todo({ id: 'td-20260131-000005', title: '逾期较晚最高优先', due: '2026-01-30', priority: 'highest' }),
    todo({ id: 'td-20260131-000006', title: '仅计划今天', scheduled: '2026-01-31', priority: 'medium' }),
  ];
  const view = getTodayView(tasks, '2026-01-31');
  assert.deepEqual(view.items.map((item) => item.title), [
    '逾期较早低优先',
    '逾期较晚最高优先',
    '今日最高',
    '今日高',
    '仅计划今天',
    '今日低',
  ]);
  assert.equal(compareTasksForDay(tasks[3], tasks[4], '2026-01-31') < 0, true);
});

test('getTodayView accepts raw text with archive and ignores archived tasks', () => {
  const text = [
    '# 待办',
    '',
    '- [ ] 今日任务 ⏫ 📅 2026-01-31 ^td-20260131-aaaaaa',
    '  详情',
    '',
    '## 归档',
    '',
    '<!-- dsh-todo:archive:start -->',
    '- [ ] 归档里未完成 📅 2026-01-01 ^td-20260131-bbbbbb',
    '<!-- dsh-todo:archive:end -->',
    '',
  ].join('\n');
  const view = getTodayView(text, '2026-01-31');
  assert.equal(view.items.length, 1);
  assert.equal(view.items[0].title, '今日任务');
  assert.equal(view.items[0].detail, '详情');
  const docView = getTodayView(parseDocument(text), '2026-01-31');
  assert.equal(docView.items.length, 1);
});

test('getTodayView validates dates and source types', () => {
  assert.throws(() => getTodayView([], '2026-02-30'), (error) => error instanceof TodoError && error.code === ErrorCodes.VALIDATION_ERROR);
  assert.throws(() => getTodayView(null, '2026-01-31'), ErrorCodes.VALIDATION_ERROR);
  assert.throws(() => getTodayView({ nope: true }, '2026-01-31'), ErrorCodes.VALIDATION_ERROR);
  const empty = getTodayView([], '2026-01-31');
  assert.deepEqual(empty.counts, { total: 0, overdue: 0, today: 0 });
  assert.deepEqual(empty.items, []);
});
