import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { Input } from '../src/engine/input'
import { Game } from '../src/game/game'

let input: Input
let axes: number[]
let game: Game
let state: any
let hint: ReturnType<typeof vi.fn>

beforeEach(() => {
  axes = [0, 0, 0, 0]
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { pointerLockElement: null })
  vi.stubGlobal('navigator', { getGamepads: () => [{ index: 0, id: 'pad', connected: true, axes, buttons: [] }] })
  input = new Input({} as HTMLCanvasElement)
  hint = vi.fn()
  game = Object.create(Game.prototype)
  state = game
  Object.assign(state, {
    input,
    mode: 'playing',
    tutorial: 'look',
    tutorialLook: 0,
    time: 0,
    fearLevel: 0,
    reducedMotion: false,
    visionTargetActor: null,
    physics: { sync() {} },
    player: {
      root: { position: new THREE.Vector3() },
      horizontalSpeed: 0,
      hidingSpot: null,
      updateFlashlight() {},
    },
    cam: { update: vi.fn(), yaw: 0, velocity: { x: 0, y: 0 }, camera: new THREE.PerspectiveCamera() },
    run: {
      phase: 'playing',
      role: 'survivor',
      escapeStage: 'explore',
      stamina: 100,
      holdingBreath: false,
      flashlightOn: true,
      battery: 100,
      visionTimer: 0,
      silenceActive: false,
    },
    cinematics: { active: false, bloodOverlay: 0 },
    stalker: { root: { visible: false }, animate() {} },
    bots: [],
    fx: { update() {} },
    world: { scene: new THREE.Scene(), update() {} },
    renderer: { render() {} },
    audio: {},
    hooks: { hint },
  })
})
afterEach(() => {
  input.dispose()
  vi.unstubAllGlobals()
})
function frame(hz: number): void {
  input.update(1 / hz)
  game.render(0, 1 / hz)
}

describe('look tutorial', () => {
  for (const hz of [30, 60, 120, 144]) {
    it(`advances from look to flashlight with right stick at ${hz} Hz`, () => {
      axes[2] = axes[3] = Math.SQRT1_2
      for (let i = 0; i < hz; i++) frame(hz)
      expect(hint).toHaveBeenCalledExactlyOnceWith('flashlight')
    })
  }
  it('does not advance from stick drift within the dead zone', () => {
    axes[2] = 0.1
    for (let i = 0; i < 144; i++) frame(144)
    expect(hint).not.toHaveBeenCalled()
  })
  it('preserves mouse-sized look deltas passed to the camera', () => {
    input.look.x = 0.06
    game.render(0, 1 / 144)
    expect(hint).toHaveBeenCalledExactlyOnceWith('flashlight')
    expect(state.cam.update.mock.calls[0][1]).toEqual({ x: 0.06, y: 0 })
  })
})
