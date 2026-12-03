import type { Allocation, Handoff, Item, Snapshot } from './types'

const isSpoke = (item: Item) => item.values.kind === '辐条'

// 料架在架现货：按规格（长度 mm）汇总件数，只认正整数件数
export function shelfStock(items: Item[]): Map<number, number> {
  const stock = new Map<number, number>()
  for (const item of items) {
    if (!isSpoke(item)) continue
    const length = Number(item.values.diameter)
    const count = Number(item.values.count)
    if (Number.isFinite(length) && length > 0 && Number.isInteger(count) && count > 0) {
      stock.set(length, (stock.get(length) ?? 0) + count)
    }
  }
  return stock
}

// 已签发且仍生效的交接单占用的料
export function occupiedStock(handoffs: Handoff[]): Map<number, number> {
  const used = new Map<number, number>()
  for (const handoff of handoffs) {
    if (handoff.status !== 'active') continue
    for (const allocation of handoff.allocations) {
      used.set(allocation.length, (used.get(allocation.length) ?? 0) + allocation.count)
    }
  }
  return used
}

// 后续试算按剩余现货配料：在架件数扣掉生效交接单的占料
export function remainingStock(items: Item[], handoffs: Handoff[]): Map<number, number> {
  const shelf = shelfStock(items)
  const used = occupiedStock(handoffs)
  const rest = new Map<number, number>()
  for (const [length, count] of shelf) {
    rest.set(length, Math.max(0, count - (used.get(length) ?? 0)))
  }
  return rest
}

// 一份演算想要签发的占料明细（同一规格两侧用量合并，避免同规格两边各算各的）
export function requiredAllocations(run: Snapshot): Allocation[] {
  const totals = new Map<number, number>()
  for (const plan of run.result.sidePlans) {
    if (plan.pickedLength === undefined) continue
    totals.set(plan.pickedLength, (totals.get(plan.pickedLength) ?? 0) + plan.sideCount)
  }
  return [...totals.entries()]
    .map(([length, count]) => ({ length, count }))
    .sort((a, b) => a.length - b.length)
}

// 还不能签发的原因：缺料的侧（指出规格，不替用户换料）+ 待复测轮组
export function openShortages(run: Snapshot): string[] {
  const lines: string[] = []
  for (const wheel of run.result.blocked) {
    lines.push(`${wheel.wheel} 待复测：${wheel.reason}`)
  }
  for (const plan of run.result.sidePlans) {
    if (plan.pickedLength !== undefined) continue
    const options = plan.candidates.length ? `可选 ${plan.candidates.join(' / ')} mm 但整副组合未凑齐` : '容差内没有足量规格'
    lines.push(`${plan.wheel} · ${plan.side}侧缺料：试算 ${plan.target.toFixed(2)} mm × ${plan.sideCount} 根，${options}`)
  }
  return lines
}

// 按规格核对现货是否够；excludeHandoffId 为本单改签场景：本单自己的占料可沿用
// 只做数量核对，绝不在这里换规格
export function checkAvailability(
  items: Item[],
  handoffs: Handoff[],
  required: Allocation[],
  excludeHandoffId?: string,
): string {
  const shelf = shelfStock(items)
  const used = occupiedStock(handoffs)
  const own = occupiedStock(handoffs.filter(handoff => handoff.id === excludeHandoffId))
  const lines: string[] = []
  for (const need of required) {
    const onShelf = shelf.get(need.length) ?? 0
    const heldByOthers = Math.max(0, (used.get(need.length) ?? 0) - (own.get(need.length) ?? 0))
    const available = onShelf - heldByOthers
    if (available < need.count) {
      lines.push(`规格 ${need.length} mm 现货不足：需 ${need.count} 根，在架 ${onShelf} 根、他单已占 ${heldByOthers} 根、仅剩 ${Math.max(0, available)} 根`)
    }
  }
  return lines.join('；')
}
