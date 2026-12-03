export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'

// 试算中某一侧的配料结论；没有 pickedLength 即这一侧缺料，不能签发
export type SidePlan = {
  wheel: string
  side: '左' | '右'
  target: number
  sideCount: number
  candidates: number[]
  pickedLength?: number
}
// 被隔离（孔数/尺码/编法几何不通过）的轮组，同样不允许签发
export type BlockedWheel = { wheel: string; reason: string }
export type Result = {
  headline: string
  summary: string
  metrics: Metric[]
  findings: Finding[]
  plot: Plot
  sidePlans: SidePlan[]
  blocked: BlockedWheel[]
}
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }

// 一次实际占料：某规格占用多少根
export type Allocation = { length: number; count: number }
// 交接凭证。active 为当前生效单；superseded 为改签后的历史凭证，原凭证保留可查
export type Handoff = {
  id: string
  runId: string
  at: string
  note: string
  allocations: Allocation[]
  status: 'active' | 'superseded'
  requestToken: string
  supersededBy?: string
  supersedes?: string
  replacedAt?: string
}
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role }
