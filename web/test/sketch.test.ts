import { describe, expect, it } from 'vitest'
import type { Point2, Point3, Stop } from '../src/lib/routing'
import {
    bendFreehandStrokes,
    fidelityToParams,
    joinStrokes,
    planSketch,
    reorderStrokes,
    routeInsertIndex,
    turningPoints,
    type Stroke,
} from '../src/lib/sketch'

describe('turning points', () => {
    /** [km east, km north] of Graz */
    const at = (x: number, y: number): Point2 => [15.44 + x / 75.9, 47.07 + y / 111.3]
    const near = (found: { point: Point2 }[], tip: Point2) =>
        found.length === 1 &&
        Math.hypot((found[0].point[0] - tip[0]) * 75.9, (found[0].point[1] - tip[1]) * 111.3) < 0.3

    it('finds the end of a drawn dead-end road at any scale', () => {
        expect(near(turningPoints([at(0, 0), at(5, 5), at(0.1, 0.1)]), at(5, 5))).toBe(true)
        // side trip of 2 km on a long ride, with a round tip and 150 m between the lines
        const trip = [at(0, 0), at(30, 0), at(30, 2), at(30.07, 2.05), at(30.15, 2), at(30.15, 0), at(70, 0)]
        expect(near(turningPoints(trip), at(30.07, 2.05))).toBe(true)
        expect(near(turningPoints([at(0, 0), at(40, 3), at(1, 1)]), at(40, 3))).toBe(true)
    })

    it('leaves loops, corners and bends of a pass road alone', () => {
        const circle = Array.from({ length: 41 }, (_, i) =>
            at(6 * Math.cos((i * Math.PI) / 20), 6 * Math.sin((i * Math.PI) / 20)),
        )
        expect(turningPoints(circle)).toEqual([])
        expect(turningPoints([at(0, 0), at(10, 0), at(10, 8), at(0, 8), at(0, 0)])).toEqual([])
        const bends = Array.from({ length: 12 }, (_, i) => at(i % 2 ? 0.5 : 0, i * 0.12))
        expect(turningPoints(bends)).toEqual([])
        expect(turningPoints([at(0, 0), at(0, 0)])).toEqual([])
    })

    it('puts the turning point in order between the shaping points', () => {
        const plan = planSketch([[at(0, 0), at(6, 0), at(6, 9), at(6.05, 0), at(14, 0)]], 55, 'tour')!
        expect(plan.fixed).toHaveLength(1)
        const i = plan.points.indexOf(plan.fixed![0])
        const north = plan.points.map(p => p[1])
        expect(north[i]).toBeGreaterThanOrEqual(Math.max(...north) - 0.001)
        expect(north[i - 1]).toBeLessThan(north[i])
        expect(north[i + 1]).toBeLessThan(north[i])
        expect(i).toBeGreaterThan(1)
        expect(i).toBeLessThan(plan.points.length - 2)
    })
})

const stroke: Stroke = [
    [15.4395, 47.0707],
    [15.48, 47.062],
    [15.53, 47.058],
    [15.58, 47.07],
    [15.63, 47.085],
]
const tap = (lon: number, lat: number): Stroke => [[lon, lat]]

describe('fidelityToParams', () => {
    it('gets stricter with fidelity and clamps', () => {
        const [loose, strict] = [fidelityToParams(0), fidelityToParams(100)]
        expect(strict.waypointKm).toBeLessThan(loose.waypointKm)
        expect(strict.minWaypoints).toBeGreaterThan(loose.minWaypoints)
        expect(fidelityToParams(-50)).toEqual(loose)
        expect(fidelityToParams(999)).toEqual(strict)
    })
})

describe('planSketch', () => {
    it('needs two points', () => {
        expect(planSketch([], 50, 'tour')).toBeNull()
        expect(planSketch([tap(15, 47)], 50, 'tour')).toBeNull()
        expect(planSketch([tap(15, 47), tap(15, 47)], 50, 'tour')).toBeNull()
    })
    it('visits tapped places exactly', () => {
        const plan = planSketch([tap(15.4, 47), tap(15.5, 47.1)], 50, 'gravel')
        expect(plan).toMatchObject({ flexible: false, typeId: 'gravel' })
        expect(plan!.points).toEqual([
            [15.4, 47],
            [15.5, 47.1],
        ] satisfies Point2[])
    })
    it('samples a freehand line as densely as the slider asks and keeps its ends', () => {
        const plan = planSketch([stroke], 60, 'tour')!
        expect(plan.points[0]).toEqual(stroke[0])
        expect(plan.points[plan.points.length - 1]).toEqual(stroke[4])
        expect(planSketch([stroke], 0, 'tour')!.points).toHaveLength(4)
        // the line is about 15 km long
        expect(planSketch([stroke], 100, 'tour')!.points).toHaveLength(13)
    })
})

it('closes a loop when the ends nearly meet, but not a short open line', () => {
    const circle: Stroke = Array.from({ length: 40 }, (_, i) => {
        const a = (i / 40) * 2 * Math.PI
        return [15.44 + 0.03 * Math.cos(a), 47.07 + 0.02 * Math.sin(a)]
    })
    circle.push([15.4699, 47.0701])
    const closed = joinStrokes([circle])
    expect(closed[closed.length - 1]).toEqual(closed[0])
    expect(joinStrokes([stroke])).toEqual(stroke)
})

describe('waypoint reordering and route-line dragging', () => {
    it('reorders strokes cleanly without mutating the input', () => {
        const list = [tap(15.1, 47), tap(15.2, 47), tap(15.3, 47)]
        const moved = reorderStrokes(list, 2, 0)
        expect(moved).toEqual([tap(15.3, 47), tap(15.1, 47), tap(15.2, 47)])
        expect(list[0]).toEqual(tap(15.1, 47))
        expect(reorderStrokes(list, 1, 1)).toBe(list)
    })

    it('picks the exact insertion index when dragging the yellow route line in tap mode', () => {
        const route: Point3[] = [
            [15.0, 47.0, 400],
            [15.1, 47.0, 400],
            [15.2, 47.0, 400],
            [15.3, 47.0, 400],
            [15.4, 47.0, 400],
        ]
        const strokes = [tap(15.0, 47.0), tap(15.2, 47.0), tap(15.4, 47.0)]
        const stops: Stop[] = [
            { point: [15.0, 47.0], name: '', at: 0 },
            { point: [15.2, 47.0], name: '', at: 15_000 },
            { point: [15.4, 47.0], name: '', at: 30_000 },
        ]
        expect(routeInsertIndex(route, stops, strokes, [15.1, 47.0])).toBe(1)
        expect(routeInsertIndex(route, stops, strokes, [15.3, 47.0])).toBe(2)
    })

    it('smoothly bends a freehand stroke toward the dragged point while anchoring ends', () => {
        const bent = bendFreehandStrokes([stroke], stroke[2], [15.53, 47.12])
        expect(bent[0][0]).toEqual(stroke[0])
        expect(bent[0][4]).toEqual(stroke[4])
        expect(bent[0][2][1]).toBeCloseTo(47.12, 4)
    })
})
