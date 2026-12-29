import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { initPhysics, Physics } from '../src/engine/physics'
import { Player } from '../src/game/player'
import type { HidingSpot } from '../src/game/world'

let physics: Physics
let scene: THREE.Scene
let player: Player

beforeEach(async () => {
  await initPhysics()
  physics = new Physics()
  physics.addStaticBox(new THREE.Vector3(0, -0.25, 0), new THREE.Vector3(40, 0.5, 40))
  scene = new THREE.Scene()
  player = new Player(physics, scene, new THREE.Vector3(0, 0, 0))
})
afterEach(() => physics.dispose())

describe('ward zero first-person player', () => {
  it('walks forward along -Z when yaw=0 and accelerates when sprinting', () => {
    for (let i = 0; i < 15; i += 1) {
      player.step(1 / 60, { moveX: 0, moveY: 1, sprint: false, crouch: false }, 0, {
        maxSpeed: 4.2,
        canSprint: true,
        isTagger: false,
      })
      physics.step(1 / 60)
    }
    const walkZ = player.root.position.z
    expect(walkZ).toBeLessThan(-0.4)

    player.teleport(new THREE.Vector3(0, 0, 0))
    for (let i = 0; i < 15; i += 1) {
      player.step(1 / 60, { moveX: 0, moveY: 1, sprint: true, crouch: false }, 0, {
        maxSpeed: 4.2,
        canSprint: true,
        isTagger: false,
      })
      physics.step(1 / 60)
    }
    expect(player.root.position.z).toBeLessThan(walkZ)
  })

  it('freezes movement inside a hiding spot and slams the door closed', () => {
    const doorPivot = new THREE.Group()
    doorPivot.rotation.y = -1.25
    const spot: HidingSpot = {
      id: 'door-test',
      kind: 'door',
      interactPos: new THREE.Vector3(-5, 0, 0),
      insidePos: new THREE.Vector3(-6, 0, 0),
      peekYaw: 0,
      outsideStalkPos: new THREE.Vector3(-3, 0, 0),
      handlePivot: new THREE.Group(),
      doorPivot,
      handleTurnPhase: 0,
    }
    player.enterHide(spot)
    expect(player.hidingSpot).toBe(spot)
    expect(doorPivot.rotation.y).toBe(0)
    expect(player.root.position.x).toBeCloseTo(-6)
    player.step(1 / 60, { moveX: 1, moveY: 1, sprint: true, crouch: false }, 0, {
      maxSpeed: 4.2,
      canSprint: true,
      isTagger: false,
    })
    expect(player.horizontalSpeed).toBe(0)
    player.exitHide()
    expect(player.hidingSpot).toBeNull()
    expect(doorPivot.rotation.y).toBe(-1.25)
  })

  it('turns off volumetric flashlight cone when battery is empty', () => {
    const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 100)
    player.updateFlashlight(cam, true, 100, 1, false)
    expect(player.flashlight.intensity).toBeGreaterThan(20)
    expect(player.flashCone.visible).toBe(true)

    player.updateFlashlight(cam, true, 0, 1, false)
    expect(player.flashlight.intensity).toBe(0)
    expect(player.flashCone.visible).toBe(false)
  })
})
