import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Input } from '../src/engine/input'

let listeners: Map<string, Set<(event: any) => void>>
let pads: Array<Gamepad | null>
let input: Input
const canvas = {} as HTMLCanvasElement

function pad(index = 0): Gamepad {
  return {
    index,
    id: `pad-${index}`,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  } as unknown as Gamepad
}
function button(p: Gamepad, index: number, down: boolean): void {
  ;(p.buttons as GamepadButton[])[index] = { pressed: down, touched: down, value: down ? 1 : 0 }
}
function emit(type: string, event: any = {}): void {
  for (const listener of listeners.get(type) ?? []) listener(event)
}
function key(type: string, code: string, typing = false): void {
  emit(type, { code, repeat: false, target: { matches: () => typing }, preventDefault: vi.fn() })
}

beforeEach(() => {
  listeners = new Map()
  pads = [pad()]
  vi.stubGlobal('window', {
    addEventListener(type: string, listener: (event: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type: string, listener: (event: any) => void) {
      listeners.get(type)?.delete(listener)
    },
  })
  vi.stubGlobal('document', { pointerLockElement: null })
  vi.stubGlobal('navigator', { getGamepads: () => pads })
  input = new Input(canvas)
})
afterEach(() => {
  input.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('controller input', () => {
  it('maps D-pad movement without requiring the left stick', () => {
    button(pads[0]!, 13, true)
    button(pads[0]!, 15, true)
    input.update()
    expect(input.method).toBe('gamepad')
    expect(input.move.x).toBeCloseTo(Math.SQRT1_2)
    expect(input.move.y).toBeCloseTo(-Math.SQRT1_2)
  })
  for (const hz of [30, 60, 120, 144]) {
    it(`turns the camera at the same rate at ${hz} FPS`, () => {
      ;(pads[0]!.axes as number[])[2] = 1
      let yaw = 0
      for (let i = 0; i < hz; i++) {
        input.update(1 / hz)
        yaw += input.takeLook().x
      }
      expect(yaw).toBeCloseTo(2.7)
    })
  }
  it('recognizes Ward Zero action bindings (interact, flashlight, vision, breath, sprint, pause)', () => {
    for (const b of [0, 1, 2, 3, 4, 5, 9]) button(pads[0]!, b, true)
    input.update()
    for (const action of ['interact', 'confirm', 'back', 'vision', 'flashlight', 'pause'] as const) {
      expect(input.consume(action)).toBe(true)
      expect(input.consume(action)).toBe(false)
    }
    expect(input.held('sprint')).toBe(true)
    expect(input.held('breath')).toBe(true)
  })
  it('clears previous pad buttons after disconnect so reconnect presses work', () => {
    button(pads[0]!, 0, true)
    input.update()
    expect(input.consume('interact')).toBe(true)
    pads = []
    input.update()
    expect(input.held('interact')).toBe(false)
    pads = [pad()]
    button(pads[0]!, 0, true)
    input.update()
    expect(input.consume('interact')).toBe(true)
  })
  it('resets button history on the disconnect event even between polls', () => {
    button(pads[0]!, 0, true)
    input.update()
    input.consume('interact')
    emit('gamepaddisconnected', { gamepad: pads[0] })
    input.update()
    expect(input.consume('interact')).toBe(true)
  })
})

describe('keyboard, mouse click-drag, and touch input', () => {
  it('supports click-and-drag look when pointer lock is not active', () => {
    emit('mousedown', { target: canvas, button: 0, clientX: 100, clientY: 100 })
    emit('mousemove', { clientX: 150, clientY: 120 })
    emit('mouseup', {})
    const look = input.takeLook()
    expect(look.x).toBeCloseTo(50 * 0.0042)
    expect(look.y).toBeCloseTo(20 * 0.0042)
  })
  it('buffers keyboard taps (E, F, Q) until consumed and ignores gameplay keys while typing', () => {
    key('keydown', 'KeyE')
    key('keyup', 'KeyE')
    key('keydown', 'KeyF')
    key('keydown', 'KeyQ')
    input.update()
    expect(input.consume('interact')).toBe(true)
    expect(input.consume('flashlight')).toBe(true)
    expect(input.consume('vision')).toBe(true)
    key('keydown', 'KeyW', true)
    input.update()
    expect(input.move.y).toBe(0)
  })
  it('applies sensitivity and inversion to touch look without time-scaling', () => {
    input.sensitivity = 2
    input.invertY = true
    input.addTouchLook(10, 20)
    input.update(1 / 30)
    expect(input.takeLook()).toEqual({ x: 10 * 0.0062 * 2, y: -20 * 0.0062 * 2 })
  })
  it('keeps touch movement and one press per touch button', () => {
    input.setTouchMove(0.4, 0.2)
    input.setTouchButton('interact', true)
    input.update()
    expect(input.move).toEqual({ x: 0.4, y: 0.2 })
    expect(input.consume('interact')).toBe(true)
    input.update()
    expect(input.consume('interact')).toBe(false)
    expect(input.held('interact')).toBe(true)
  })
})
