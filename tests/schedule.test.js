import test from 'node:test';
import assert from 'node:assert/strict';
import { upcomingDates } from '../src/lib/schedule.js';

// Sunday collection: opens the Sunday before at 18:00, closes Friday 12:00 (Lagos, UTC+1).
const sunday = { id: 1, method: 'pickup', label: 'Sunday', time_window: '', weekday: 0, opens_days_before: 7, opens_time: '18:00', cutoff_days_before: 2, cutoff_time: '12:00', capacity_bottles: null, enabled: true };
const at = (iso, blackouts = [], option = sunday) => upcomingDates([option], blackouts, Date.parse(iso));
const open = (...a) => at(...a).open.map((d) => d.date);

test('open until exactly Friday noon in Lagos', () => {
  assert.deepEqual(open('2026-11-27T10:59:59Z'), ['2026-11-29']);
  assert.deepEqual(open('2026-11-27T11:00:00Z'), []);
});

test('closed between the cut-off and Sunday evening, then open for the next week', () => {
  const shut = at('2026-11-28T09:00:00Z');
  assert.deepEqual(shut.open, []);
  assert.equal(shut.upcoming[0].date, '2026-12-06');
  assert.equal(shut.upcoming[0].opensAt, '2026-11-29T17:00:00.000Z');
  assert.deepEqual(open('2026-11-29T16:59:59Z'), []);
  assert.deepEqual(open('2026-11-29T17:00:00Z'), ['2026-12-06']);
});

test('the date follows Lagos time around midnight', () => {
  assert.deepEqual(open('2026-11-22T23:30:00Z'), ['2026-11-29']);
});

test('blocked and switched-off dates are never offered', () => {
  assert.deepEqual(open('2026-11-23T09:00:00Z', ['2026-11-29']), []);
  assert.deepEqual(at('2026-11-23T09:00:00Z', [], { ...sunday, enabled: false }), { open: [], upcoming: [] });
});

test('without an opening rule, several future weeks are offered', () => {
  assert.deepEqual(open('2026-11-23T09:00:00Z', [], { ...sunday, opens_days_before: null }), ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20']);
});
