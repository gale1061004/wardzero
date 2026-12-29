import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/game/config'
import {
  activateGenerator,
  catchPlayer,
  completeEscape,
  createRun,
  formatClock,
  recordInfection,
  stars,
  tickRun,
  triggerVisionPeek,
} from '../src/game/rules'

describe('ward zero run rules', () => {
  it('activates emergency generators and triggers Escape Climax on the final unit', () => {
    let s = createRun('survivor', 3)
    expect(s.escapeStage).toBe('explore')
    for (let i = 0; i < CONFIG.run.generatorsTotal - 1; i += 1) {
      const r = activateGenerator(s)
      expect(r.triggeredClimax).toBe(false)
      expect(r.points).toBe(CONFIG.score.generator)
      s = r.state
    }
    const finalRes = activateGenerator(s)
    expect(finalRes.triggeredClimax).toBe(true)
    expect(finalRes.state.escapeStage).toBe('climax')
    expect(finalRes.state.score).toBe(CONFIG.score.generator * CONFIG.run.generatorsTotal)
  })

  it('wins when climbing the perimeter fence and awards time, stealth, and escape bonuses', () => {
    let s = createRun('survivor', 3)
    s = tickRun(s, 20)
    s = { ...s, nursesBetrayed: true }
    const won = completeEscape(s)
    expect(won.phase).toBe('won')
    expect(won.escapeStage).toBe('escaped')
    expect(won.timeBonus).toBe(Math.ceil(CONFIG.run.seconds - 20) * CONFIG.score.timeBonus)
    expect(won.stealthBonus).toBe(CONFIG.score.stealthBonus)
    expect(won.escapeBonus).toBe(CONFIG.score.escapeBonus)
    expect(won.score).toBe(won.timeBonus + won.stealthBonus + won.escapeBonus)
  })

  it('drains flashlight battery over time and shuts off at zero', () => {
    let s = createRun('survivor', 3)
    s = tickRun(s, 10)
    expect(s.battery).toBeCloseTo(CONFIG.player.batteryMax - CONFIG.player.batteryDrain * 10)
    expect(s.flashlightOn).toBe(true)
    s = tickRun(s, 100)
    expect(s.battery).toBe(0)
    expect(s.flashlightOn).toBe(false)
  })

  it('loses on capture or when time expires, and freezes state afterward', () => {
    const caught = catchPlayer(createRun('survivor', 3))
    expect(caught.phase).toBe('lost')
    expect(caught.loseReason).toBe('caught')
    expect(caught.lives).toBe(0)
    expect(tickRun(caught, 5)).toBe(caught)

    const timedOut = tickRun(createRun('survivor', 3), CONFIG.run.seconds)
    expect(timedOut.phase).toBe('lost')
    expect(timedOut.loseReason).toBe('time')
    expect(activateGenerator(timedOut).points).toBe(0)
  })

  it('supports tagger infection mode winning once all survivors are mutated', () => {
    let s = createRun('tagger', 2)
    s = { ...s, survivorsTotal: 2, survivorsAlive: 2 }
    const first = recordInfection(s)
    expect(first.allInfected).toBe(false)
    expect(first.points).toBe(CONFIG.score.infection)
    const second = recordInfection(first.state)
    expect(second.allInfected).toBe(true)
    expect(second.state.phase).toBe('won')
  })

  it('consumes vision-peeking charges cleanly and prevents overlapping activations', () => {
    const s = createRun('survivor', 3)
    const first = triggerVisionPeek(s, '서지민', 5)
    expect(first.activated).toBe(true)
    expect(first.state.visionCharges).toBe(s.visionCharges - 1)
    expect(first.state.visionTargetName).toBe('서지민')
    const dup = triggerVisionPeek(first.state, '김도현', 5)
    expect(dup.activated).toBe(false)
  })

  it('rates stars and formats clocks', () => {
    const fastWin = completeEscape(createRun('survivor', 3))
    expect(stars(fastWin)).toBe(3)
    const slowWin = completeEscape({ ...tickRun(createRun('survivor', 3), CONFIG.run.seconds * 0.75), battery: 5 })
    expect(stars(slowWin)).toBe(1)
    expect(stars(createRun('survivor', 3))).toBe(0)
    expect(formatClock(150)).toBe('2:30')
    expect(formatClock(59.2)).toBe('1:00')
    expect(formatClock(0)).toBe('0:00')
  })
})
