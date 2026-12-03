import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  { key: 'crosses', label: '编法交叉数（两侧）', type: 'number', min: 0, max: 6, step: 1 },
  { key: 'holeDiameter', label: '法兰辐条孔直径', type: 'number', unit: 'mm', min: 2, max: 4, step: 0.1 },
  { key: 'shortfall', label: '允许料长低于试算值', type: 'number', unit: 'mm', min: 0, max: 3, step: 0.1 },
  { key: 'overlap', label: '允许料长高于试算值', type: 'number', unit: 'mm', min: 0, max: 3, step: 0.1 },
]

export const scenarios: Scenario[] = [
  { name: '三交叉换辐', description: '依原三交叉编法估算，优先核对巷跑后轮的两侧备料。', values: { crosses: 3, holeDiameter: 2.5, shortfall: 1, overlap: 1 } },
  { name: '二交叉试配', description: '台架试排二交叉，重新核对各长度料盒是否能凑齐整副。', values: { crosses: 2, holeDiameter: 2.5, shortfall: 1, overlap: 1 } },
  { name: '严差备料', description: '保留三交叉，试算偏差缩窄到前后各 0.5 毫米。', values: { crosses: 3, holeDiameter: 2.5, shortfall: 0.5, overlap: 0.5 } },
]
