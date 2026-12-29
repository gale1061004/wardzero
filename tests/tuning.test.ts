import { afterEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CONFIG, DEFAULT_CONFIG } from '../src/game/config'
import { tuning } from '../src/game/tuning'
import { initPhysics, Physics } from '../src/engine/physics'
import { Player } from '../src/game/player'
import { FirstPersonCamera } from '../src/game/camera'
import { createRun } from '../src/game/rules'

const defaults = Object.fromEntries(tuning.controls.map(control => [control.id, control.default]))
afterEach(() => {
  tuning.apply(defaults)
  tuning.activate('run')
})

describe('Ward Zero Three.js tuning', () => {
  it('validates the entire patch before committing and preserves source defaults', () => {
    const before = tuning.read()
    for (const patch of [
      { 'player.walkSpeed': 6, 'camera.fov': 999 },
      { 'player.walkSpeed': 8 },
      { 'player.walkSpeed': 4.13 },
      { 'player.walkSpeed': '5' },
      { 'camera.fov': Infinity },
      { unknown: 4 },
    ]) {
      expect(() => tuning.apply(patch)).toThrow()
      expect(tuning.read()).toEqual(before)
    }
    tuning.apply({ 'player.walkSpeed': 5.5, 'player.sprintSpeed': 9 })
    expect(CONFIG.player.walkSpeed).toBe(5.5)
    expect(CONFIG.player.sprintSpeed).toBe(9)
    expect(DEFAULT_CONFIG.player.walkSpeed).toBe(4.2)
  })

  it('keeps next-run values pending until the run boundary', () => {
    tuning.apply({ 'run.seconds': 300 })
    expect(CONFIG.run.seconds).toBe(DEFAULT_CONFIG.run.seconds)
    expect(createRun().timeLeft).toBe(DEFAULT_CONFIG.run.seconds)
    tuning.activate('run')
    expect(createRun().timeLeft).toBe(300)
  })

  it('changes live player sprint speed and camera FOV immediately', async () => {
    await initPhysics()
    const physics = new Physics()
    physics.addStaticBox(new THREE.Vector3(0, -0.25, 0), new THREE.Vector3(40, 0.5, 40))
    const scene = new THREE.Scene()
    const player = new Player(physics, scene, new THREE.Vector3(0, 0, 0))
    const camera = new FirstPersonCamera()
    try {
      tuning.apply({ 'player.sprintSpeed': 12 })
      player.step(1 / 60, { moveX: 0, moveY: 1, sprint: true, crouch: false }, 0, {
        maxSpeed: CONFIG.player.walkSpeed,
        canSprint: true,
        isTagger: false,
      })
      expect(Math.abs(player.velocity.z)).toBeGreaterThan(0.5)

      const before = camera.camera.projectionMatrix.clone()
      tuning.apply({ 'camera.fov': 85 })
      camera.update(new THREE.Vector3(0, 0, 0), { x: 0, y: 0 }, 1, {})
      expect(camera.camera.fov).toBeCloseTo(85, 0)
      expect(camera.camera.projectionMatrix.equals(before)).toBe(false)
    } finally {
      physics.dispose()
    }
  })

  it('marks ranked eligibility cleanly on gameplay edits vs cosmetic edits', () => {
    tuning.activate('run')
    tuning.apply({ 'camera.fov': 75, 'run.seconds': 300 })
    expect(tuning.unranked).toBe(false)
    tuning.apply({ 'stalker.chaseSpeed': 3.5 })
    expect(tuning.unranked).toBe(true)
    tuning.apply(defaults)
    expect(tuning.unranked).toBe(true)
    tuning.activate('run')
    expect(tuning.unranked).toBe(false)
  })
})
