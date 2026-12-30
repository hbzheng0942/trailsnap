import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronDown, RefreshCw } from 'lucide-react'
import { listProviderActivities } from '../../lib/import/client'
import {
  ENV_LABELS, YEAR_2026, filterActivities, mergePage, needsMore,
  type DateRange, type Environment, type EnvironmentFilter,
} from '../../lib/import/activityFilters'
import type { ProviderId, ProviderListResponse } from '../../lib/import/types'

interface Props {
  provider: ProviderId
  label: string
  initialPage: ProviderListResponse
  multi: boolean
  importing: boolean
  downloadCount: number
  onImport: (ids: string[]) => void
}

const environments: EnvironmentFilter[] = ['all', 'outdoor', 'indoor', 'unknown']
const badgeColors = {
  outdoor: 'bg-primary/10 text-primary',
  indoor: 'bg-sky-400/10 text-sky-300',
  unknown: 'bg-white/5 text-on-surface-variant',
}
const tab = 'min-h-9 rounded-md px-2 text-xs font-semibold transition-colors aria-pressed:bg-surface-container-highest aria-pressed:text-primary hover:text-on-surface'
const dateInput = 'min-w-0 w-full rounded-md border border-white/15 bg-surface-container px-1.5 py-2 text-xs text-on-surface [color-scheme:dark] focus:border-primary'

function durationText(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
}

export function ProviderActivityPicker({ provider, label, initialPage, multi, importing, downloadCount, onImport }: Props) {
  const [list, setList] = useState(() => mergePage(provider, initialPage))
  const [range, setRange] = useState<DateRange | null>(null)
  const [draft, setDraft] = useState<DateRange | null>(null)
  const [environment, setEnvironment] = useState<EnvironmentFilter>('all')
  const [overrides, setOverrides] = useState(new Map<string, Environment>())
  const [selected, setSelected] = useState<string[]>([])
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const more = needsMore(list, range)
  const invalid = !!draft?.to && draft.from > draft.to
  const { visible, counts, distance, duration } = useMemo(() => {
    const rows = list.rows.map(row => ({
      ...row, environment: overrides.get(row.id) ?? row.environment,
    }))
    return filterActivities(rows, range, environment)
  }, [list, range, environment, overrides])
  const selectedSet = new Set(selected)
  const selectedIds = visible.filter(row => selectedSet.has(row.id)).map(row => row.id)
  const full = selectedIds.length === visible.length

  useEffect(() => () => request.current?.abort(), [])

  async function load(target: DateRange | null, refresh = false) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setFetching(true)
    setError('')
    try {
      let current = list
      if (refresh) {
        const first = await listProviderActivities(provider, null, signal)
        if (signal.aborted) return
        current = mergePage(provider, first)
        setSelected([])
        setList(current)
      }
      // Keep pages sequential (provider sessions are updated per request). Pause runaway feeds.
      const maxPages = target ? 60 : refresh ? 0 : 1
      for (let i = 0; i < maxPages && needsMore(current, target); i++) {
        const page = await listProviderActivities(provider, current.nextCursor, signal)
        if (signal.aborted) return
        current = mergePage(provider, page, current)
        setList(current)
      }
    } catch (err) {
      if (!signal.aborted) setError(err instanceof Error ? err.message : '拉取失败，请重试。')
    } finally {
      if (request.current === controller) setFetching(false)
    }
  }

  function applyRange(next: DateRange | null) {
    request.current?.abort()
    setDraft(null)
    setSelected([])
    setRange(next)
    setError('')
    if (next && needsMore(list, next)) void load(next)
  }

  function toggle(id: string) {
    if (!multi) setSelected([id])
    else if (selectedIds.includes(id)) setSelected(selectedIds.filter(item => item !== id))
    else setSelected([...selectedIds, id])
  }

  const annual = range?.from === YEAR_2026.from && range.to === YEAR_2026.to
  const custom = range && !annual
  return (
    <fieldset disabled={importing} className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-headline text-base font-bold text-on-surface">{label}</h3>
        <button type="button" disabled={fetching} onClick={() => load(range, true)}
          className="flex items-center gap-1.5 py-1 text-xs text-on-surface-variant hover:text-primary disabled:opacity-50">
          <RefreshCw size={13} className={fetching ? 'animate-spin' : ''} /> 刷新
        </button>
      </div>
      <div role="group" aria-label="活动日期" className="grid grid-cols-3 gap-1 rounded-lg bg-surface-container-lowest p-1 text-on-surface-variant">
        <button type="button" className={tab} aria-pressed={!range && !draft} onClick={() => applyRange(null)}>不限日期</button>
        <button type="button" className={tab} aria-pressed={annual && !draft} onClick={() => applyRange(YEAR_2026)}>2026 全年</button>
        <button type="button" className={tab + ' flex items-center justify-center gap-1'} aria-pressed={Boolean(draft || custom)}
          onClick={() => setDraft(draft ? null : range ?? YEAR_2026)}>
          <CalendarDays size={14} /> 自定义
        </button>
      </div>
      {draft ? (
        <div>
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 space-y-1 text-[11px] text-on-surface-variant">
              <span>开始日期</span>
              <input type="date" className={dateInput} value={draft.from}
                onChange={event => setDraft({ ...draft, from: event.target.value })} />
            </label>
            <label className="min-w-0 flex-1 space-y-1 text-[11px] text-on-surface-variant">
              <span>结束日期</span>
              <input type="date" className={dateInput} value={draft.to}
                onChange={event => setDraft({ ...draft, to: event.target.value })} />
            </label>
            <button type="button" className="h-9 rounded-md bg-primary/10 px-2.5 text-xs font-bold text-primary disabled:opacity-40"
              disabled={!draft.from || !draft.to || invalid} onClick={() => applyRange(draft)}>应用</button>
          </div>
          {invalid && <p role="alert" className="mt-1 text-xs text-error">开始日期不能晚于结束日期</p>}
        </div>
      ) : custom && (
        <button type="button" onClick={() => setDraft(range)} className="block text-xs tabular-nums text-primary">
          {range.from} 至 {range.to}
        </button>
      )}
      <div role="group" aria-label="活动环境" className="flex items-center justify-between gap-1 border-b border-white/10 text-xs">
        {environments.map(key => (
          <button key={key} type="button" aria-pressed={environment === key}
            onClick={() => { setEnvironment(key); setSelected([]) }}
            className="flex items-center gap-1 whitespace-nowrap border-b-2 border-transparent py-2 text-on-surface-variant hover:text-on-surface aria-pressed:border-primary aria-pressed:text-primary sm:gap-2 sm:px-2">
            {ENV_LABELS[key]} <span className="font-headline tabular-nums">{counts[key]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 font-headline text-xs tabular-nums text-on-surface-variant">
          <span>{more ? '已加载 ' : ''}{visible.length} 条</span>
          <strong className="text-base text-on-surface">{(distance / 1000).toFixed(2)} km</strong>
          <span>{durationText(duration)}</span>
        </div>
        {multi && visible.length > 0 && (
          <button type="button" disabled={fetching || !!draft}
            onClick={() => setSelected(full ? [] : visible.map(row => row.id))}
            className="py-1 text-xs text-primary disabled:opacity-40">
            {full ? '取消全选' : '全选'}
          </button>
        )}
      </div>
      {error && <p role="alert" className="break-words text-xs text-error">{error}</p>}
      {more && range && (
        <div className="flex items-center justify-between gap-2 text-xs text-amber-200" role="status">
          <span>{fetching ? '正在拉取范围内活动…' : '尚未拉取完整日期范围'}</span>
          <button type="button" className="shrink-0 underline" onClick={() => fetching ? request.current?.abort() : load(range)}>
            {fetching ? '停止' : '继续拉取'}
          </button>
        </div>
      )}
      <div key={`${range?.from}-${range?.to}-${environment}`} className="max-h-[clamp(9rem,calc(100dvh-30rem),22rem)] space-y-1.5 overflow-y-auto overscroll-contain">
        {!visible.length && !fetching && <p className="py-6 text-center text-sm text-on-surface-variant">{more ? '已加载的活动中没有匹配项' : '没有符合条件的活动'}</p>}
        {visible.map(row => {
          const checked = selectedSet.has(row.id)
          return (
            <div key={row.id} className={`flex items-center gap-2 rounded-lg border pr-2 ${checked ? 'border-primary/70 bg-primary/5' : 'border-white/10 bg-surface-container hover:border-primary/40'}`}>
              <button type="button" aria-pressed={checked} onClick={() => toggle(row.id)}
                disabled={!!draft}
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2.5 text-left disabled:opacity-50 sm:px-3">
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center border ${multi ? 'rounded-sm' : 'rounded-full'} ${checked ? 'border-primary bg-primary text-surface' : 'border-white/30'}`}>
                  {checked && <Check size={13} strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-on-surface">{row.title}</span>
                  <span className="block text-[11px] tabular-nums text-on-surface-variant">{row.day || '日期未知'} · {durationText(row.durationS)}</span>
                </span>
                <span className="shrink-0 font-headline text-xs font-bold tabular-nums text-on-surface sm:text-sm">{(row.distanceM / 1000).toFixed(2)} km</span>
              </button>
              <label className={`relative shrink-0 rounded-md ${badgeColors[row.environment]}`}>
                <select aria-label={`${row.title} 的室内外标签`} title="调整标签，仅对本次导入有效"
                  className="block appearance-none rounded-md border-none bg-transparent bg-none py-1.5 pl-2 pr-5 text-[11px] focus:ring-primary"
                  value={row.environment} onChange={event => {
                    const next = event.target.value as Environment
                    setOverrides(prev => new Map(prev).set(row.id, next))
                    if (environment !== 'all' && environment !== next) setSelected(ids => ids.filter(id => id !== row.id))
                  }}>
                  <option value="outdoor">室外</option>
                  <option value="indoor">室内</option>
                  <option value="unknown">未识别</option>
                </select>
                <ChevronDown size={12} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" />
              </label>
            </div>
          )
        })}
      </div>
      {!range && more && (
        <button type="button" onClick={() => load(null)} disabled={fetching}
          className="w-full py-1 text-xs text-on-surface-variant hover:text-primary">{fetching ? '拉取中…' : '加载更多'}</button>
      )}
      <p className="text-[11px] leading-relaxed text-on-surface-variant">
        {!multi && '单次活动模式可选 1 条。'}无 GPS 轨迹的活动计入上方汇总，无法生成路线。
      </p>
      <button type="button" onClick={() => onImport(selectedIds)} disabled={fetching || !!draft || !selectedIds.length}
        className="w-full rounded-lg bg-primary px-4 py-3 font-headline text-sm font-bold text-surface transition-all hover:brightness-110 disabled:opacity-40">
        {importing ? `正在导入 ${downloadCount} / ${selectedIds.length}` : `导入已选活动（${selectedIds.length}）`}
      </button>
    </fieldset>
  )
}
