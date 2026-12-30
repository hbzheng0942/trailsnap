import type { ProviderActivitySummary, ProviderId, ProviderListResponse } from './types'

export type Environment = 'outdoor' | 'indoor' | 'unknown'
export type EnvironmentFilter = 'all' | Environment
export type DateRange = { from: string; to: string }

export const YEAR_2026: DateRange = { from: '2026-01-01', to: '2026-12-31' }
export const ENV_LABELS = { all: '全部', outdoor: '室外', indoor: '室内', unknown: '未识别' }

export function activityEnvironment(provider: ProviderId, item: ProviderActivitySummary): Environment {
  if (typeof item.indoor === 'boolean') return item.indoor ? 'indoor' : 'outdoor'
  const type = item.type.toLowerCase().replace(/[\s_-]/g, '')
  // Virtual rides can have a full GPS track. Missing GPS alone is inconclusive.
  const indoor = /indoor|virtual|treadmill|stationary|spinning|zwift|rouvy|trainerroad|kickr|室内|跑步机|骑行台|动感单车|虚拟骑|虚拟跑/i
  if (indoor.test(type) || type === 'trainer' || indoor.test(item.title)) return 'indoor'
  if (provider === 'coros') {
    if (['101', '201', '701', '800'].includes(type)) return 'indoor'
    if (['100', '102', '103', '104', '200', '202', '203', '204', '205', '900'].includes(type)) return 'outdoor'
  }
  if (/outdoor|openwater|mountainbik|gravel|trailrun|hiking|roadbik|roadcycl|commut|户外|室外|公路骑行|越野跑|徒步/i.test(type + ' ' + item.title)) return 'outdoor'
  if (/^(cycling|running|walking|ride|run|walk|hike|ebikeride|mountainbikeride|gravelride|骑行|跑步|步行)$/.test(type)) return 'outdoor'
  return 'unknown'
}

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const date = new Date(day)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
}

export function activityDay(provider: ProviderId, item: ProviderActivitySummary): string {
  if (item.localDate && validDay(item.localDate)) return item.localDate
  const raw = item.startTime.trim()
  const day = raw.slice(0, 10)
  // Retain calendar dates and explicit activity-local offsets across time zones.
  if (validDay(day) && (raw.length === 10 || /[+-](?!00:00)\d\d:\d\d$/.test(raw))) return day
  if (provider === 'coros' && validDay(day) && raw.slice(10).startsWith('T00:00:00')) return day
  if (raw[4] === '-' && !validDay(day)) return ''
  // Older Garmin bridges expose startTimeGMT without a timezone suffix.
  const gmt = provider.startsWith('garmin_') && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(raw)
  const date = /^\d{10}(\d{3})?$/.test(raw)
    ? new Date(Number(raw) * (raw.length === 10 ? 1000 : 1))
    : new Date(gmt ? raw.replace(' ', 'T') + 'Z' : raw)
  if (!Number.isFinite(date.getTime())) return ''
  const two = (n: number) => String(n).padStart(2, '0')
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
}

export type ActivityRow = ProviderActivitySummary & { day: string; environment: Environment }
export type ActivityList = {
  rows: ActivityRow[]
  nextCursor: string | null
  cursors: Set<string>
  oldestDay: string
}

export function mergePage(provider: ProviderId, page: ProviderListResponse, previous?: ActivityList): ActivityList {
  const cursors = new Set(previous?.cursors)
  if (previous?.nextCursor) cursors.add(previous.nextCursor)
  if (page.nextCursor && cursors.has(page.nextCursor)) throw new Error('平台返回了重复分页，已停止拉取。请刷新重试。')

  const rows = new Map(previous?.rows.map(row => [row.id, row]))
  let oldestDay = previous?.oldestDay ?? ''
  for (const item of page.items) {
    const day = activityDay(provider, item)
    if (day && (!oldestDay || day < oldestDay)) oldestDay = day
    rows.set(item.id, { ...item, day, environment: activityEnvironment(provider, item) })
  }
  return { rows: [...rows.values()], nextCursor: page.nextCursor, cursors, oldestDay }
}

// Providers page newest first. A page ending on Jan 1 can still have Jan 1 on the next page.
export function needsMore(list: ActivityList, range: DateRange | null) {
  return Boolean(list.nextCursor && (!range || !list.oldestDay || list.oldestDay >= range.from))
}

export function filterActivities(rows: ActivityRow[], range: DateRange | null, environment: EnvironmentFilter) {
  const counts = { all: 0, outdoor: 0, indoor: 0, unknown: 0 }
  let distance = 0
  let duration = 0
  const visible = rows.filter(row => {
    if (range && (!row.day || row.day < range.from || row.day > range.to)) return false
    counts.all++
    counts[row.environment]++
    if (environment !== 'all' && row.environment !== environment) return false
    distance += row.distanceM
    duration += row.durationS
    return true
  })
  return { visible, counts, distance, duration }
}
