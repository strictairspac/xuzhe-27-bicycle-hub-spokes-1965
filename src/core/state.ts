import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { checkAvailability, openShortages, requiredAllocations } from './inventory'
import type { Handoff, Item, Parameters, Role, State } from './types'

export type RequestResult = { ok: boolean; error: string }

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator' }
  const observers = new Set<() => void>()

  function publish(next: State) {
    current = next
    for (const refresh of observers) refresh()
  }

  // 别的标签页写入时，storage 事件触发：重读最新状态，保证本页不会拿旧内存去超占
  const host: typeof globalThis = typeof window !== 'undefined' ? window : globalThis
  if (host.addEventListener) {
    host.addEventListener('storage', event => {
      const storageEvent = event as StorageEvent
      if (!storageEvent.key?.includes(':workspace:')) return
      const latest = readState()
      if (latest) publish(latest)
    })
  }

  // 所有写操作都走事务：重读存储里的最新状态 -> 原子校验和变更 -> 一次写入。
  // JS 单线程下“读-校验-写”在同一个同步执行栈内完成，两个标签页同时提交时
  // 只有一个标签页先写成功，后写者重读后会看到已占用的料，从而拒绝超占。
  function transact(mutate: (latest: State) => State | string): RequestResult {
    const latest = readState() ?? current
    const outcome = mutate(latest)
    if (typeof outcome === 'string') return { ok: false, error: outcome }
    const error = writeState(outcome)
    if (error) return { ok: false, error }
    publish(outcome)
    return { ok: true, error: '' }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) {
      return transact(latest => ({ ...latest, role })).error
    },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      return transact(latest => {
        if (!item.id) return { ...latest, items: [...latest.items, { ...item, id: crypto.randomUUID() }] }
        return { ...latest, items: latest.items.map(existing => existing.id === item.id ? item : existing) }
      }).error
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return transact(latest => ({ ...latest, items: latest.items.filter(item => item.id !== id) })).error
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      return transact(latest => {
        try {
          // 试算按最新的剩余现货（在架件数扣除已签发占料）配料，但不占料
          const latestItems = latest.items.filter(item => selected.includes(item.id))
          if (!latestItems.length) return '请至少选择一条记录。'
          const result = evaluate(latestItems, parameters, latest.handoffs)
          const snapshot = {
            id: crypto.randomUUID(),
            at: new Date().toISOString(),
            scenario,
            parameters: { ...parameters },
            inputs: latestItems.map(item => item.name + ' · ' + item.id),
            result,
          }
          return { ...latest, runs: [snapshot, ...latest.runs] }
        } catch {
          return '演算未完成，请检查当前输入和参数。'
        }
      }).error
    },

    // 签发：只在此时按演算选定的规格实际占料。缺料只指出规格，不换料。
    sign(runId: string, note: string, requestToken: string): RequestResult {
      if (current.role !== 'reviewer') return { ok: false, error: '请切换到复核员后签发。' }
      if (!note.trim()) return { ok: false, error: '请填写交接说明。' }
      if (!requestToken) return { ok: false, error: '缺少请求凭证，无法保证重试幂等。' }
      return transact(latest => {
        // 重试幂等优先：同一请求凭证已经成功过，原样返回成功，不重复占料
        if (latest.handoffs.some(handoff => handoff.requestToken === requestToken)) return latest
        const run = latest.runs.find(row => row.id === runId)
        if (!run) return '这份演算记录已经不存在。'
        const active = latest.handoffs.find(handoff => handoff.status === 'active' && handoff.runId === runId)
        if (active) return '这份记录已签发；如需更换方案请走改签。'
        const shortageLines = openShortages(run)
        if (shortageLines.length) return '两侧未凑齐，不能签发：' + shortageLines.join('；')
        const required = requiredAllocations(run)
        // 按规格核对剩余现货，绝不替换规格
        const lack = checkAvailability(latest.items, latest.handoffs, required)
        if (lack) return '占料失败，未换料：' + lack
        const handoff: Handoff = {
          id: crypto.randomUUID(),
          runId,
          at: new Date().toISOString(),
          note: note.trim(),
          allocations: required,
          status: 'active',
          requestToken,
        }
        return { ...latest, handoffs: [handoff, ...latest.handoffs] }
      })
    },

    // 改签：沿用本单已占的料；新方案两侧都凑齐才换单，失败时旧单和占料照旧。
    resign(activeHandoffId: string, targetRunId: string, note: string, requestToken: string): RequestResult {
      if (current.role !== 'reviewer') return { ok: false, error: '请切换到复核员后改签。' }
      if (!note.trim()) return { ok: false, error: '请填写交接说明。' }
      if (!requestToken) return { ok: false, error: '缺少请求凭证，无法保证重试幂等。' }
      return transact(latest => {
        // 重试幂等优先：同一请求凭证已成功过（原单可能已被自己改签留档），原样返回
        if (latest.handoffs.some(handoff => handoff.requestToken === requestToken)) return latest
        const old = latest.handoffs.find(handoff => handoff.id === activeHandoffId && handoff.status === 'active')
        if (!old) return '原交接单已不存在或已被改签。'
        const target = latest.runs.find(run => run.id === targetRunId)
        if (!target) return '目标演算记录已经不存在。'
        // 两侧都凑齐才换单：缺料侧和待复测轮组都点名报出
        const shortageLines = openShortages(target)
        if (shortageLines.length) return '改签未生效，旧单和占料照旧：' + shortageLines.join('；')
        const required = requiredAllocations(target)
        // 本单已占的料可沿用：核对时排除旧单自身的占用，只跟其他生效单和在架现货比
        const lack = checkAvailability(latest.items, latest.handoffs, required, old.id)
        if (lack) return '改签未生效，旧单和占料照旧；缺料规格如下，未换料：' + lack
        const now = new Date().toISOString()
        const replacement: Handoff = {
          id: crypto.randomUUID(),
          runId: targetRunId,
          at: now,
          note: note.trim(),
          allocations: required,
          status: 'active',
          requestToken,
          supersedes: old.id,
        }
        const archived: Handoff = { ...old, status: 'superseded', supersededBy: replacement.id, replacedAt: now }
        return {
          ...latest,
          handoffs: [replacement, ...latest.handoffs.map(handoff => handoff.id === old.id ? archived : handoff)],
        }
      })
    },
  }
}

export const workspace = createWorkspace()
