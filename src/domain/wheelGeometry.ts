import type { PlotLayout } from '../core/types'

// Park Tool's wheelbuilding worksheet defines the ERD, flange pitch circles,
// center-to-flange distances and lacing counts used by this symmetric-rim model.
const TAU = 2 * Math.PI

export function spokeLength(rim: number, flange: number, offset: number, holes: number, crosses: number, bore: number) {
  const r = rim / 2
  const f = flange / 2
  const angle = crosses * TAU / (holes / 2)
  return Math.hypot(r - f * Math.cos(angle), f * Math.sin(angle), offset) - bore / 2
}

export function lacingDiagram(rim: number, flange: number, holes: number, crosses: number, wheelName: string): PlotLayout {
  const width = 340
  const height = 210
  const radius = 90
  const flangeRadius = radius * flange / rim
  const center = { x: width / 2, y: height / 2 }
  const polar = (distance: number, angle: number): [number, number] => [center.x + distance * Math.cos(angle), center.y + distance * Math.sin(angle)]
  const circle = (distance: number) => Array.from({ length: 73 }, (_, index) => polar(distance, index * TAU / 72))
  const paths = [
    { label: wheelName + '轮圈', points: circle(radius), tone: 'neutral' as const },
    { label: '左侧法兰孔圆', points: circle(flangeRadius), tone: 'neutral' as const },
  ]
  const spokes = Array.from({ length: holes / 2 }, (_, index) => {
    const angle = index * TAU / (holes / 2)
    const spread = crosses * TAU / (holes / 2) * (index % 2 ? -1 : 1)
    return { label: `左侧第 ${index + 1} 根`, points: [polar(flangeRadius, angle), polar(radius, angle + spread)], tone: 'good' as const }
  })
  return { width, height, paths: [...paths, ...spokes] }
}
