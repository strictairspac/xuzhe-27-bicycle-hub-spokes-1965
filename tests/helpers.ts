// 最小 localStorage 垫片：多个“标签页”共享同一存储，并按浏览器语义派发 storage 事件
export class MemoryStorage {
  private map = new Map<string, string>()
  listeners = new Set<(event: StorageEvent) => void>()

  get length() { return this.map.size }
  key(index: number) { return [...this.map.keys()][index] ?? null }
  getItem(key: string) { return this.map.has(key) ? this.map.get(key)! : null }
  setItem(key: string, value: string) {
    const oldValue = this.getItem(key)
    this.map.set(key, String(value))
    for (const listener of this.listeners) {
      listener({ key, oldValue, newValue: String(value) } as StorageEvent)
    }
  }
  removeItem(key: string) {
    const oldValue = this.getItem(key)
    this.map.delete(key)
    for (const listener of this.listeners) {
      listener({ key, oldValue, newValue: null } as StorageEvent)
    }
  }
  clear() { this.map.clear() }
}

export const storageKey = 'xuzhe-27-bicycle-hub-spokes:workspace:v2'

export function installStorage(storage: MemoryStorage) {
  Object.assign(globalThis, {
    localStorage: storage,
    addEventListener: (_type: string, handler: (event: StorageEvent) => void) => storage.listeners.add(handler),
    removeEventListener: (_type: string, handler: (event: StorageEvent) => void) => storage.listeners.delete(handler),
  })
}

export function seedItems() {
  // 两个 32 孔轮组（每侧 16 根）+ 四个规格的料架
  const wheel = (prefix: string, group: string, erd: number, leftD: number, leftOff: number, rightD: number, rightOff: number) => [
    { id: `${prefix}R`, name: `${group}轮圈`, group, values: { kind: '轮圈', diameter: erd, offset: 0, holes: 32, count: 0 }, note: '' },
    { id: `${prefix}L`, name: `${group}左法兰`, group, values: { kind: '左法兰', diameter: leftD, offset: leftOff, holes: 32, count: 0 }, note: '' },
    { id: `${prefix}F`, name: `${group}右法兰`, group, values: { kind: '右法兰', diameter: rightD, offset: rightOff, holes: 32, count: 0 }, note: '' },
  ]
  const spoke = (id: string, length: number, count: number) => ({
    id, name: `辐条${length}`, group: 'J 形料架', values: { kind: '辐条', diameter: length, offset: 0, holes: 0, count }, note: '',
  })
  return [
    ...wheel('A', '巷跑后轮', 598, 56, 36, 59, 18),
    ...wheel('B', '轻驮前轮', 582, 58, 24, 52, 30),
    spoke('S280', 280, 34),
    spoke('S282', 282, 22),
    spoke('S288', 288, 18),
    spoke('S290', 290, 38),
  ]
}

type SeedItem = ReturnType<typeof seedItems>[number]

export function seedState(storage: MemoryStorage, items: SeedItem[] = seedItems()) {
  storage.setItem(storageKey, JSON.stringify({ items, runs: [], handoffs: [], role: 'reviewer' }))
}

// 直接改存储里的 items（模拟别人盘点/改了料架），保留演算和凭证
export function replaceItemsInStorage(storage: MemoryStorage, items: SeedItem[]) {
  const state = JSON.parse(storage.getItem(storageKey)!)
  state.items = items
  storage.setItem(storageKey, JSON.stringify(state))
}

export const controls = { crosses: 3, holeDiameter: 2.5, shortfall: 2, overlap: 2 }
export const wideControls = { crosses: 3, holeDiameter: 2.5, shortfall: 3, overlap: 3 }

// 只保留一个轮组（巷跑后轮），用于必须两侧凑齐的并发场景
export function singleWheelItems() {
  return seedItems().filter(item => item.group !== '轻驮前轮')
}

// 改签专用：单轮组 + 足量 280（二交叉两侧都选 280，共 32 根），保证两轮试算都能凑齐
export function resignItems() {
  return [
    ...singleWheelItems().map(item =>
      item.id === 'S290' ? { ...item, values: { ...item.values, count: 32 } } : item),
    { id: 'S280B', name: 'J 弯直径 2.0 · 280 补格', group: 'J 形料架', values: { kind: '辐条', diameter: 280, offset: 0, holes: 0, count: 40 }, note: '' },
  ]
}
