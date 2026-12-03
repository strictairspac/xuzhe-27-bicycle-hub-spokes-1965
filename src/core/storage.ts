import { meta } from './workspace'
import type { Handoff, State } from './types'

const legacyKey = meta.slug + ':workspace:v1'
const key = meta.slug + ':workspace:v2'

function normalizeHandoff(raw: unknown): Handoff | undefined {
  if (!raw || typeof raw !== 'object') return
  const value = raw as Record<string, unknown>
  if (typeof value.runId !== 'string' || typeof value.at !== 'string' || typeof value.note !== 'string') return
  // 旧版凭证没有占料明细与请求号：补默认值后仍作为生效凭证保留
  return {
    id: typeof value.id === 'string' ? value.id : crypto.randomUUID(),
    runId: value.runId,
    at: value.at,
    note: value.note,
    allocations: Array.isArray(value.allocations) ? value.allocations as Handoff['allocations'] : [],
    status: value.status === 'superseded' ? 'superseded' : 'active',
    requestToken: typeof value.requestToken === 'string' ? value.requestToken : 'legacy:' + value.runId,
    ...(typeof value.supersededBy === 'string' ? { supersededBy: value.supersededBy } : {}),
    ...(typeof value.supersedes === 'string' ? { supersedes: value.supersedes } : {}),
    ...(typeof value.replacedAt === 'string' ? { replacedAt: value.replacedAt } : {}),
  }
}

function normalize(data: unknown): State | undefined {
  if (!data || typeof data !== 'object') return
  const value = data as Record<string, unknown>
  if (!Array.isArray(value.items) || !Array.isArray(value.runs)) return
  if (!['operator', 'reviewer', 'reader'].includes(value.role as string)) return
  const handoffs = Array.isArray(value.handoffs)
    ? value.handoffs.map(normalizeHandoff).filter((item): item is Handoff => Boolean(item))
    : []
  // 旧版演算结果没有结构化配料方案，补空数组，避免老数据渲染时报错
  const runs = value.runs.map(run => {
    const record = run as State['runs'][number]
    return {
      ...record,
      result: {
        ...record.result,
        sidePlans: Array.isArray(record.result.sidePlans) ? record.result.sidePlans : [],
        blocked: Array.isArray(record.result.blocked) ? record.result.blocked : [],
      },
    }
  })
  return { items: value.items as State['items'], runs, handoffs, role: value.role as State['role'] }
}

export function readState(): State | undefined {
  try {
    const current = normalize(JSON.parse(localStorage.getItem(key) ?? 'null'))
    if (current) return current
    // 首次升级：迁移 v1 快照，迁移后旧键保留不删，原凭证可查
    const legacy = normalize(JSON.parse(localStorage.getItem(legacyKey) ?? 'null'))
    if (legacy) {
      writeState(legacy)
      return legacy
    }
    return
  } catch {
    return
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
