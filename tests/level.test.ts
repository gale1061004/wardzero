import { describe, expect, it } from 'vitest'
import { HOSPITAL_WALLS, HOSPITAL_WAYPOINTS, isWalkable, rng } from '../src/game/world'

describe('ward zero hospital layout', () => {
  it('keeps the player spawn and every AI navigation waypoint unobstructed', () => {
    expect(isWalkable(0, 12.2, 0.48, false)).toBe(true)
    for (const wp of HOSPITAL_WAYPOINTS) {
      expect(isWalkable(wp.x, wp.z, 0.48, false), `waypoint (${wp.x},${wp.z})`).toBe(true)
    }
  })

  it('blocks hospital walls and the locked perimeter fence until escape opens', () => {
    expect(HOSPITAL_WALLS.length).toBeGreaterThan(8)
    expect(isWalkable(-4.5, -13.5, 0.4, false)).toBe(false)
    expect(isWalkable(0, -16, 0.4, false)).toBe(true)
    expect(isWalkable(0, -24.5, 0.4, false)).toBe(false)
    expect(isWalkable(0, -25.0, 0.4, true)).toBe(true)
  })

  it('keeps all three emergency generator alcoves reachable', () => {
    expect(isWalkable(-12.2, -12.6, 0.45, false)).toBe(true)
    expect(isWalkable(12.2, -12.2, 0.45, false)).toBe(true)
    expect(isWalkable(12.4, 12.2, 0.45, false)).toBe(true)
    expect(isWalkable(7.0, 6.8, 0.45, false)).toBe(true)
  })

  it('rng is deterministic', () => {
    const a = rng(7)
    const b = rng(7)
    for (let i = 0; i < 5; i += 1) expect(a()).toBe(b())
  })
})
