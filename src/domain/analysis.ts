import type { BlockedWheel, Finding, Handoff, Item, Mark, Parameters, Result, SidePlan } from '../core/types'
import { remainingStock } from '../core/inventory'
import { lacingDiagram, spokeLength } from './wheelGeometry'

const datum = (item: Item, key: string) => Number(item.values[key])
const clean = (value: string | number | undefined, fallback: number, min: number, max: number) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}
const precision = (number: number) => number.toFixed(2)
const stockTolerance = 0.00001

// 试算只做模拟配料：现货以“在架件数 − 已签发占料”的剩余现货为准，本函数不产生任何占料
export function evaluate(items: Item[], parameters: Parameters, handoffs: Handoff[] = []): Result {
  const crosses = Math.floor(clean(parameters.crosses, 3, 0, 6))
  const bore = clean(parameters.holeDiameter, 2.5, 2, 4)
  const under = clean(parameters.shortfall, 1, 0, 3)
  const over = clean(parameters.overlap, 1, 0, 3)
  const stock = remainingStock(items, handoffs)
  const wheels = new Map<string, Item[]>()
  const findings: Finding[] = []
  const marks: Mark[] = []
  const sidePlans: SidePlan[] = []
  const blocked: BlockedWheel[] = []
  let prepared = 0
  let waiting = 0
  let invalid = 0
  let needed = 0
  let diagram: ReturnType<typeof lacingDiagram> | undefined
  for (const item of items) {
    if (item.values.kind === '辐条') continue
    const rows = wheels.get(item.group) ?? []
    rows.push(item)
    wheels.set(item.group, rows)
  }

  for (const [name, rows] of wheels) {
    const rims = rows.filter(row => row.values.kind === '轮圈')
    const lefts = rows.filter(row => row.values.kind === '左法兰')
    const rights = rows.filter(row => row.values.kind === '右法兰')
    const [rim] = rims
    const [left] = lefts
    const [right] = rights
    const flag = (description: string) => {
      invalid += 1
      blocked.push({ wheel: name, reason: description })
      findings.push({ id: rows[0].id, title: name, value: '核对尺码', detail: description, tone: 'warn' })
    }
    if (rims.length !== 1 || lefts.length !== 1 || rights.length !== 1) {
      flag('同一轮组须有且仅有一条轮圈、左法兰和右法兰记录。以记录分组为轮组标识。')
      continue
    }
    const count = datum(rim, 'holes')
    if (!Number.isInteger(count) || count < 8 || count > 72 || count % 4 || count !== datum(left, 'holes') || count !== datum(right, 'holes')) {
      flag('圈鼓孔数须一致且为 4 的倍数，方可应用本模型的对称交叉编法。')
      continue
    }

    const diameter = datum(rim, 'diameter')
    const flanges = [left, right].map(row => ({ diameter: datum(row, 'diameter'), offset: datum(row, 'offset') }))
    if (!Number.isFinite(diameter) || flanges.some(flange => !Number.isFinite(flange.diameter) || !Number.isFinite(flange.offset) || flange.diameter <= bore || flange.offset < 0 || flange.diameter >= diameter)) {
      flag('法兰孔圆、轮圈有效直径或轴向距离超出模型。')
      continue
    }
    const angle = 4 * Math.PI * crosses / count
    if (angle >= Math.acos(Math.max(...flanges.map(flange => flange.diameter)) / diameter)) {
      flag('该交叉数下，辐条的投影会向法兰孔圆内侧牵拉。请核对较低交叉数。')
      continue
    }

    const lengths = flanges.map(flange => spokeLength(diameter, flange.diameter, flange.offset, count, crosses, bore))
    const sideCount = count / 2
    const candidateLists = lengths.map(target => [...stock.entries()].filter(([length, available]) =>
      available >= sideCount && length >= target - under - stockTolerance && length <= target + over + stockTolerance
    ).map(([length]) => length))
    const choices = candidateLists[0].flatMap(leftLength => candidateLists[1].flatMap(rightLength => {
      if (leftLength === rightLength && (stock.get(leftLength) ?? 0) < count) return []
      return [{
        leftLength,
        rightLength,
        cost: Math.abs(leftLength - lengths[0]) + Math.abs(rightLength - lengths[1]),
      }]
    })).sort((a, b) => a.cost - b.cost || a.leftLength - b.leftLength || a.rightLength - b.rightLength)
    const chosen = choices[0]
    if (chosen) {
      prepared += 1
      needed += count
      // 模拟扣减剩余现货，保证后续轮组按扣减后的余量继续配料；这里不写回任何状态
      for (const selected of [chosen.leftLength, chosen.rightLength]) stock.set(selected, (stock.get(selected) ?? 0) - sideCount)
    } else {
      waiting += 1
    }
    if (!diagram) diagram = lacingDiagram(diameter, flanges[0].diameter, count, crosses, name)

    for (const [index, flange] of [left, right].entries()) {
      const side: '左' | '右' = index === 0 ? '左' : '右'
      const target = lengths[index]
      const select = chosen ? (index === 0 ? chosen.leftLength : chosen.rightLength) : undefined
      const options = candidateLists[index]
      const plan: SidePlan = { wheel: name, side, target, sideCount, candidates: options, ...(select !== undefined ? { pickedLength: select } : {}) }
      sidePlans.push(plan)
      const detail = select === undefined
        ? `试算 ${precision(target)} mm × ${sideCount} 根。${options.length ? `本侧有 ${options.join(' / ')} mm 可选，组合未凑齐，未占料。` : '本侧没有足量且在容差内的规格，未占料。'}`
        : `试算 ${precision(target)} mm × ${sideCount} 根，拟用 ${select} mm，偏差 ${select - target > 0 ? '+' : ''}${precision(select - target)} mm；签发时才实际占料。`
      findings.push({
        id: flange.id, title: `${name} · ${side}侧`, detail, value: select === undefined ? '待补料' : `${select} mm`, tone: select === undefined ? 'warn' : 'good',
      })
      marks.push({ label: `${name} ${side}`, value: Number(target.toFixed(2)), limit: select, group: select === undefined ? '待补料' : `拟用 ${select} mm` })
    }
  }
  const metric: Result = {
    headline: wheels.size ? `${prepared} 副可齐料，${waiting} 副待补料${invalid ? `，${invalid} 副待复测` : ''}` : '先登记轮圈和两侧法兰',
    summary: '试算按剩余现货（在架件数扣除已签发占料）模拟配料，不预留任何料；实际占料只在交接页签发或改签成功时发生。先以实物核对厂商的编法许可和辐帽啮合长度。',
    metrics: [
      { label: '试算编法', value: crosses ? `${crosses} 交叉` : '径向零交叉', detail: '两侧采用相同交叉数' },
      { label: '试算需料', value: `${needed} 根`, detail: '仅模拟扣减剩余现货，签发时才占料' },
      { label: '尺寸需复测', value: `${invalid} 副`, detail: '孔数、尺寸或交叉几何待核对' },
    ],
    findings,
    plot: { title: '两侧名义长度与拟用规格', unit: 'mm', variant: 'range', marks, ...(diagram ? { layout: diagram } : {}) },
    sidePlans,
    blocked,
  }
  return metric
}
