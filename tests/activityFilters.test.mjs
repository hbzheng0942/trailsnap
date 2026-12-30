// node --experimental-strip-types --test tests/activityFilters.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  YEAR_2026, activityDay, activityEnvironment, filterActivities, mergePage, needsMore,
} from '../src/lib/import/activityFilters.ts'

const item = (id, startTime, extra = {}) => ({
  id, startTime, type: 'cycling', title: 'Ride', distanceM: 1250, durationS: 600, ...extra,
})

test('date filters respect activity-local dates, offsets, invalid dates and inclusive endpoints', () => {
  const rows = [
    item('old', '2025-12-31'),
    item('first', '2025-12-31T18:30:00Z', { localDate: '2026-01-01' }),
    item('last', '2026-12-31T23:58:00-06:00'),
    item('new', '2027-01-01'),
    item('invalid', '2026-02-29'),
    item('missing', ''),
  ]
  const list = mergePage('garmin_cn', { items: rows, nextCursor: null })
  const filtered = filterActivities(list.rows, YEAR_2026, 'all')
  assert.deepEqual(filtered.visible.map(a => a.id), ['first', 'last'])
  assert.equal(filtered.distance, 2500)
  assert.equal(filtered.duration, 1200)
  assert.equal(filterActivities(list.rows, null, 'all').visible.length, 6)
  assert.equal(activityDay('coros', item('c', '2026-01-01T00:00:00+00:00')), '2026-01-01')
})

test('cursor scans cross empty pages, deduplicate activities and include every Jan 1 activity', () => {
  let list = mergePage('garmin_global', { items: [item('a', '2026-01-01')], nextCursor: '30' })
  assert.equal(needsMore(list, YEAR_2026), true)
  list = mergePage('garmin_global', { items: [], nextCursor: '60' }, list)
  assert.equal(needsMore(list, YEAR_2026), true)
  list = mergePage('garmin_global', {
    items: [item('a', '2026-01-01'), item('b', '2026-01-01', { indoor: true, distanceM: 0 }), item('c', '2025-12-31')],
    nextCursor: '90',
  }, list)
  assert.equal(needsMore(list, YEAR_2026), false)
  assert.equal(needsMore(list, null), true)
  assert.equal(list.rows.length, 3)
  const result = filterActivities(list.rows, { from: '2026-01-01', to: '2026-01-01' }, 'indoor')
  assert.deepEqual(result.visible.map(a => a.id), ['b'])
  assert.deepEqual(result.counts, { all: 2, outdoor: 1, indoor: 1, unknown: 0 })
  assert.equal(result.duration, 600)
  assert.throws(() => mergePage('garmin_global', { items: [], nextCursor: '30' }, list), /重复分页/)
})

test('platform flags take precedence, without guessing from missing GPS or unknown numeric codes', () => {
  const env = (provider, type, extra) => activityEnvironment(provider, item('a', '', { type, ...extra }))
  assert.equal(env('garmin_cn', 'cycling', { indoor: true }), 'indoor')
  assert.equal(env('garmin_global', 'treadmill_running'), 'indoor')
  assert.equal(env('strava', 'VirtualRide'), 'indoor')
  assert.equal(env('igpsport', '999', { title: '骑行台间歇' }), 'indoor')
  assert.equal(env('igpsport', '201'), 'unknown')
  assert.equal(env('coros', '201'), 'indoor')
  assert.equal(env('coros', '200'), 'outdoor')
  assert.equal(env('coros', 'other', { indoor: false }), 'outdoor')
})
