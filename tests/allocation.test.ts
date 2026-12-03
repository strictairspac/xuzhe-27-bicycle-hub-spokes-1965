import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controls, installStorage, MemoryStorage, replaceItemsInStorage, resignItems, seedItems, seedState, singleWheelItems, storageKey, wideControls } from './helpers.ts'

type Workspace = Awaited<ReturnType<typeof openTab>>
type WorkspaceItem = ReturnType<typeof seedItems>[number]

async function openTab(shared: MemoryStorage) {
  installStorage(shared)
  const { createWorkspace } = await import('../src/core/state.ts')
  return createWorkspace()
}

function runOnce(workspace: Workspace, suffix = '', overrides: Record<string, number> = {}, items: WorkspaceItem[] = seedItems()) {
  const error = workspace.run({ ...controls, ...overrides }, '三交叉换辐' + suffix, items.map(item => item.id))
  assert.equal(error, '')
  return workspace.state().runs[0]
}

const activeOf = (workspace: Workspace) => workspace.state().handoffs.filter(h => h.status === 'active')

test('试算只模拟配料不占料；签发后才产生按规格合并的占料', async () => {
  const shared = new MemoryStorage()
  seedState(shared)
  const tab = await openTab(shared)
  const run = runOnce(tab)
  assert.equal(run.result.sidePlans.length, 4)
  assert.equal(activeOf(tab).length, 0)

  const result = tab.sign(run.id, '首单', 'token-1')
  assert.equal(result.ok, true, result.error)
  assert.equal(activeOf(tab).length, 1)
  const total = activeOf(tab)[0].allocations.reduce((sum, item) => sum + item.count, 0)
  const prepared = Number(run.result.headline.match(/(\d+) 副可齐料/)![1])
  assert.equal(total, prepared * 32)
})

test('两个标签页同时看中同一盒料：先签成功，后签被拒且不超占', async () => {
  const shared = new MemoryStorage()
  // 几何上 巷跑后轮 三交叉需要 290(16)+288(16)；料架只够这一副，且只保留这一个轮组
  const scarce = singleWheelItems().map(item =>
    item.id === 'S288' || item.id === 'S290' ? { ...item, values: { ...item.values, count: 16 } }
      : item.values.kind === '辐条' ? { ...item, values: { ...item.values, count: 0 } } : item)
  seedState(shared, scarce)
  const tabA = await openTab(shared)
  const tabB = await openTab(shared)
  tabA.run({ ...controls }, '甲稀缺方案', scarce.map(item => item.id))
  // tabB 在甲签之前完成自己的试算（两页都看中同一盒料）
  tabB.run({ ...controls }, '乙稀缺方案', scarce.map(item => item.id))
  const resA = tabA.sign(tabA.state().runs.find(run => run.scenario === '甲稀缺方案')!.id, '甲标签页', 'token-A')
  const resB = tabB.sign(tabB.state().runs.find(run => run.scenario === '乙稀缺方案')!.id, '乙标签页', 'token-B')
  assert.equal(resA.ok, true, resA.error)
  assert.equal(resB.ok, false)
  assert.match(resB.error, /现货不足/)
  assert.match(resB.error, /288 mm|290 mm/)
  const saved = JSON.parse(shared.getItem(storageKey)!)
  const active = saved.handoffs.filter((h: { status: string }) => h.status === 'active')
  assert.equal(active.length, 1)
  for (const allocation of active[0].allocations) {
    const shelf = scarce.find(item => item.values.diameter === allocation.length)!.values.count as number
    assert.ok(allocation.count <= shelf, `规格 ${allocation.length} 超占`)
  }
})

test('缺料只指出规格，绝不擅自换料，也不产生凭证', async () => {
  const shared = new MemoryStorage()
  const noSpokes = seedItems().filter(item => item.values.kind !== '辐条')
  seedState(shared, noSpokes)
  const tab = await openTab(shared)
  tab.run({ ...controls }, '无料方案', noSpokes.map(item => item.id))
  const run = tab.state().runs[0]
  const result = tab.sign(run.id, '硬签', 'token-x')
  assert.equal(result.ok, false)
  assert.match(result.error, /缺料/)
  assert.match(result.error, /mm/)
  assert.equal(activeOf(tab).length, 0)
})

test('签发重试不重复占料：同一请求凭证第二次幂等返回', async () => {
  const shared = new MemoryStorage()
  seedState(shared)
  const tab = await openTab(shared)
  const run = runOnce(tab)
  const first = tab.sign(run.id, '首单', 'same-token')
  const retry = tab.sign(run.id, '首单', 'same-token')
  assert.equal(first.ok, true)
  assert.equal(retry.ok, true)
  assert.equal(activeOf(tab).length, 1)
  const saved = JSON.parse(shared.getItem(storageKey)!)
  assert.equal(saved.handoffs.length, 1)
})

test('改签成功：旧凭证留档、新凭证生效且链路互指，仍只有一张生效单', async () => {
  const shared = new MemoryStorage()
  const items = resignItems()
  seedState(shared, items)
  const tab = await openTab(shared)
  const wide = wideControls
  // 三交叉：290×16 + 288×16；二交叉：280×32，两组规格不同
  const run1 = runOnce(tab, '-旧', wide, items)
  assert.deepEqual(run1.result.sidePlans.map(p => p.pickedLength), [290, 288])
  assert.equal(tab.sign(run1.id, '旧单', 'token-old').ok, true)
  const old = activeOf(tab)[0]

  const run2 = runOnce(tab, '-新', { ...wide, crosses: 2 }, items)
  assert.deepEqual(run2.result.sidePlans.map(p => p.pickedLength), [280, 280])
  const ok = tab.resign(old.id, run2.id, '改签说明', 'token-new')
  assert.equal(ok.ok, true, ok.error)

  const archived = tab.state().handoffs.find(h => h.id === old.id)!
  assert.equal(archived.status, 'superseded')
  const current = activeOf(tab)
  assert.equal(current.length, 1)
  assert.equal(archived.supersededBy, current[0].id)
  assert.equal(current[0].supersedes, old.id)
  assert.equal(current[0].runId, run2.id)
  assert.deepEqual(current[0].allocations, [{ length: 280, count: 32 }])
})

test('改签失败：新规格现货不足时旧单与占料照旧，错误点名缺料规格', async () => {
  const shared = new MemoryStorage()
  const items = resignItems()
  seedState(shared, items)
  const tab = await openTab(shared)
  const wide = wideControls
  const run1 = runOnce(tab, '-旧', wide, items)
  assert.equal(tab.sign(run1.id, '旧单', 'token-old').ok, true)
  const old = activeOf(tab)[0]
  const oldAllocations = JSON.parse(JSON.stringify(old.allocations))

  // 目标演算基于充足现货，两侧凑齐且需要 280×32
  const target = runOnce(tab, '-目标', { ...wide, crosses: 2 }, items)
  assert.deepEqual(target.result.sidePlans.map(p => p.pickedLength), [280, 280])

  // 随后盘点把 280 清空（旧单用的是 288/290，不受影响）：新方案拿不到料
  const gutted = items.map(item =>
    item.values.kind === '辐条' && item.values.diameter === 280
      ? { ...item, values: { ...item.values, count: 0 } } : item)
  replaceItemsInStorage(shared, gutted)

  const fail = tab.resign(old.id, target.id, '再改', 'token-fail')
  assert.equal(fail.ok, false)
  assert.match(fail.error, /改签未生效，旧单和占料照旧/)
  assert.match(fail.error, /280 mm/)
  const current = activeOf(tab)
  assert.equal(current.length, 1)
  assert.equal(current[0].id, old.id)
  assert.equal(current[0].runId, run1.id)
  assert.deepEqual(current[0].allocations, oldAllocations)
  assert.equal(tab.state().handoffs.filter(h => h.status === 'superseded').length, 0)
})

test('改签可沿用本单已占料：新需求等于旧占料时即便现货被砍光也能换单', async () => {
  const shared = new MemoryStorage()
  const items = resignItems()
  seedState(shared, items)
  const tab = await openTab(shared)
  const wide = wideControls
  // 签发前并排做两份同参数演算：它们的拟占料完全相同
  const run1 = runOnce(tab, '-旧', wide, items)
  const target = runOnce(tab, '-同料', wide, items)
  assert.deepEqual(
    target.result.sidePlans.map(p => p.pickedLength),
    run1.result.sidePlans.map(p => p.pickedLength),
  )
  tab.sign(run1.id, '旧单', 't-old')
  const old = activeOf(tab)[0]
  // 把在架现货砍到恰好等于旧单占用：本单自己的占料可沿用
  const tight = items.map(item =>
    item.values.kind === '辐条' ? { ...item, values: { ...item.values, count: 0 } } : item)
  for (const allocation of old.allocations) {
    tight.find(item => item.values.diameter === allocation.length)!.values.count = allocation.count
  }
  replaceItemsInStorage(shared, tight)

  const ok = tab.resign(old.id, target.id, '同料改签', 't-same')
  assert.equal(ok.ok, true, ok.error)
  const current = activeOf(tab)
  assert.equal(current.length, 1)
  assert.equal(current[0].runId, target.id)
  assert.deepEqual(current[0].allocations, old.allocations)
})

test('改签重试幂等：同凭证重复提交不产生第二张单', async () => {
  const shared = new MemoryStorage()
  const items = resignItems()
  seedState(shared, items)
  const tab = await openTab(shared)
  const wide = wideControls
  // 三交叉与二交叉两份演算都在签发前生成，各自两侧凑齐
  const run1 = runOnce(tab, '-旧', wide, items)
  const run2 = runOnce(tab, '-新', { ...wide, crosses: 2 }, items)
  tab.sign(run1.id, '旧单', 't1')
  const old = activeOf(tab)[0]
  const r1 = tab.resign(old.id, run2.id, '改签', 't2')
  const r2 = tab.resign(old.id, run2.id, '改签', 't2')
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.equal(activeOf(tab).length, 1)
  assert.equal(tab.state().handoffs.filter(h => h.status === 'superseded').length, 1)
})

test('后续试算按剩余现货配料：被占满的规格不会再被选中', async () => {
  const shared = new MemoryStorage()
  seedState(shared)
  const tab = await openTab(shared)
  const run1 = runOnce(tab)
  tab.sign(run1.id, '首单', 'tk')
  const { remainingStock } = await import('../src/core/inventory.ts')
  const rest = remainingStock(tab.state().items, tab.state().handoffs)

  const run2 = runOnce(tab, '-第二轮')
  for (const plan of run2.result.sidePlans) {
    if (plan.pickedLength === undefined) continue
    assert.ok((rest.get(plan.pickedLength) ?? 0) >= plan.sideCount,
      `规格 ${plan.pickedLength} 剩余不足 ${plan.sideCount} 根却被选中`)
  }
  assert.ok([...rest.values()].some(count => count < 16))
})

test('跨标签页 storage 事件刷新内存：乙页再签看到甲页占用而被拒', async () => {
  const shared = new MemoryStorage()
  // 单轮组、料架只够一副（288/290 各 16 根）：两页试算都能签，但合起来必然超占
  const scarce = singleWheelItems().map(item =>
    item.id === 'S288' || item.id === 'S290' ? { ...item, values: { ...item.values, count: 16 } }
      : item.values.kind === '辐条' ? { ...item, values: { ...item.values, count: 0 } } : item)
  seedState(shared, scarce)
  const tabA = await openTab(shared)
  const tabB = await openTab(shared)
  tabA.run({ ...controls }, '甲方案', scarce.map(item => item.id))
  tabB.run({ ...controls }, '乙方案', scarce.map(item => item.id))
  const runA = tabA.state().runs.find(run => run.scenario === '甲方案')!
  const runB = tabB.state().runs.find(run => run.scenario === '乙方案')!
  // 甲先签，storage 事件应已刷新乙页内存
  assert.equal(tabA.sign(runA.id, '甲先签', 'ta').ok, true)
  assert.equal(activeOf(tabB).length, 1)
  // 乙再签同一盒料：按最新存储核对，发现已被甲占用
  const res = tabB.sign(runB.id, '乙后签', 'tb')
  assert.equal(res.ok, false)
  assert.match(res.error, /现货不足/)
  assert.equal(activeOf(tabB).length, 1)
})
