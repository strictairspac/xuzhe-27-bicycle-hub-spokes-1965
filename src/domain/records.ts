import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  { key: 'kind', label: '记录类型', type: 'select', options: ['轮圈', '左法兰', '右法兰', '辐条'] },
  { key: 'diameter', label: '轮圈 ERD / 法兰孔圆 / 辐条长度', type: 'number', unit: 'mm', min: 1, max: 900, step: 0.1 },
  { key: 'offset', label: '法兰距轴中心面（其他填 0）', type: 'number', unit: 'mm', min: 0, max: 150, step: 0.1 },
  { key: 'holes', label: '圈鼓总孔数（辐条填 0）', type: 'number', min: 0, max: 72, step: 1 },
  { key: 'count', label: '辐条现货数量（其他填 0）', type: 'number', unit: '根', min: 0, max: 2000, step: 1 },
]

export const seedRecords: Item[] = [
  { id: 'W11', name: '巷跑后轮圈', group: '巷跑后轮', values: { kind: '轮圈', diameter: 598, offset: 0, holes: 32, count: 0 }, note: '相对两孔实测，已把原辐帽垫片算进有效直径。' },
  { id: 'W12', name: '巷跑后轮非驱动侧', group: '巷跑后轮', values: { kind: '左法兰', diameter: 56, offset: 36, holes: 32, count: 0 }, note: '孔圆由两相对孔测得，左侧偏心较大。' },
  { id: 'W13', name: '巷跑后轮驱动侧', group: '巷跑后轮', values: { kind: '右法兰', diameter: 59, offset: 18, holes: 32, count: 0 }, note: '距轴中心面需扣除右锁母的测量基准。' },
  { id: 'W21', name: '轻驮前轮圈', group: '轻驮前轮', values: { kind: '轮圈', diameter: 582, offset: 0, holes: 32, count: 0 }, note: '测量时将辐帽平贴于安装孔座。' },
  { id: 'W22', name: '轻驮前轮碟侧', group: '轻驮前轮', values: { kind: '左法兰', diameter: 58, offset: 24, holes: 32, count: 0 }, note: '碟片侧离轴中心 24 毫米。' },
  { id: 'W23', name: '轻驮前轮非碟侧', group: '轻驮前轮', values: { kind: '右法兰', diameter: 52, offset: 30, holes: 32, count: 0 }, note: '轴端码计入卡尺基准。' },
  { id: 'S01', name: 'J 弯直径 2.0 · 280', group: 'J 形料架', values: { kind: '辐条', diameter: 280, offset: 0, holes: 0, count: 34 }, note: '料盒 05，有一盒拆封。' },
  { id: 'S02', name: 'J 弯直径 2.0 · 282', group: 'J 形料架', values: { kind: '辐条', diameter: 282, offset: 0, holes: 0, count: 22 }, note: '料盒 06，直条待复测。' },
  { id: 'S03', name: 'J 弯直径 2.0 · 288', group: 'J 形料架', values: { kind: '辐条', diameter: 288, offset: 0, holes: 0, count: 18 }, note: '料盒 09，足够单侧 16 根。' },
  { id: 'S04', name: 'J 弯直径 2.0 · 290', group: 'J 形料架', values: { kind: '辐条', diameter: 290, offset: 0, holes: 0, count: 38 }, note: '料盒 11 两格，先用已开格。' },
]
