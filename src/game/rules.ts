import type { PlayerRole } from '../engine/save'
import { CONFIG } from './config'

export type RunPhase = 'playing' | 'cinematic' | 'won' | 'lost'
export type EscapeStage = 'explore' | 'climax' | 'escaped'
export type LoseReason = 'caught' | 'time' | null

export type ParticipantStatus = 'alive' | 'infected' | 'escaped'

export type ParticipantSummary = {
  id: string
  name: string
  isPlayer: boolean
  status: ParticipantStatus
}

export type RunState = {
  phase: RunPhase
  role: PlayerRole
  escapeStage: EscapeStage
  loseReason: LoseReason
  score: number
  elapsed: number
  timeLeft: number
  generatorsLit: number
  generatorsTotal: number
  infections: number
  survivorsTotal: number
  survivorsAlive: number
  infectedCount: number
  battery: number
  flashlightOn: boolean
  stamina: number
  breath: number
  holdingBreath: boolean
  noiseLevel: number
  hiding: boolean
  silenceActive: boolean
  visionCharges: number
  visionTimer: number
  visionTargetName: string
  stealthBonus: number
  escapeBonus: number
  timeBonus: number
  unranked: boolean
  lives: number
  invulnerable: number
  nursesBetrayed: boolean
}

export function createRun(role: PlayerRole = 'survivor', botCount = CONFIG.run.botCount, unranked = false): RunState {
  const survivorsTotal = botCount + 1
  return {
    phase: 'playing',
    role,
    escapeStage: 'explore',
    loseReason: null,
    score: 0,
    elapsed: 0,
    timeLeft: CONFIG.run.seconds,
    generatorsLit: 0,
    generatorsTotal: CONFIG.run.generatorsTotal,
    infections: 0,
    survivorsTotal,
    survivorsAlive: survivorsTotal,
    infectedCount: 1,
    battery: CONFIG.player.batteryMax,
    flashlightOn: true,
    stamina: CONFIG.player.staminaMax,
    breath: CONFIG.player.breathMax,
    holdingBreath: false,
    noiseLevel: 0,
    hiding: false,
    silenceActive: false,
    visionCharges: 2,
    visionTimer: 0,
    visionTargetName: '',
    stealthBonus: 0,
    escapeBonus: 0,
    timeBonus: 0,
    unranked,
    lives: CONFIG.run.lives,
    invulnerable: 0,
    nursesBetrayed: false,
  }
}

export function tickRun(state: RunState, dt: number): RunState {
  if (state.phase !== 'playing') return state
  const elapsed = state.elapsed + dt
  const timeLeft = Math.max(0, state.timeLeft - dt)
  const invulnerable = Math.max(0, state.invulnerable - dt)
  const visionTimer = Math.max(0, state.visionTimer - dt)
  const visionTargetName = visionTimer > 0 ? state.visionTargetName : ''

  let battery = state.battery
  let flashlightOn = state.flashlightOn
  if (flashlightOn && battery > 0) {
    battery = Math.max(0, battery - CONFIG.player.batteryDrain * dt)
    if (battery <= 0.01) {
      battery = 0
      flashlightOn = false
    }
  }

  if (timeLeft <= 0) {
    return {
      ...state,
      elapsed,
      timeLeft: 0,
      invulnerable,
      visionTimer,
      visionTargetName,
      battery,
      flashlightOn,
      phase: 'lost',
      loseReason: 'time',
    }
  }

  return {
    ...state,
    elapsed,
    timeLeft,
    invulnerable,
    visionTimer,
    visionTargetName,
    battery,
    flashlightOn,
  }
}

/** Activate one emergency generator; hitting the target triggers Escape Climax! */
export function activateGenerator(state: RunState): { state: RunState; triggeredClimax: boolean; points: number } {
  if (state.phase !== 'playing' || state.generatorsLit >= state.generatorsTotal) {
    return { state, triggeredClimax: false, points: 0 }
  }
  const generatorsLit = state.generatorsLit + 1
  const points = CONFIG.score.generator
  const triggeredClimax = generatorsLit >= state.generatorsTotal
  return {
    points,
    triggeredClimax,
    state: {
      ...state,
      generatorsLit,
      score: state.score + points,
      escapeStage: triggeredClimax ? 'climax' : state.escapeStage,
    },
  }
}

/** Player climbs over the perimeter fence during Escape Climax -> victory! */
export function completeEscape(state: RunState): RunState {
  if (state.phase === 'won' || state.phase === 'lost') return state
  const timeBonus = Math.ceil(state.timeLeft) * CONFIG.score.timeBonus
  const stealthBonus = state.nursesBetrayed ? CONFIG.score.stealthBonus : Math.round(CONFIG.score.stealthBonus * 0.5)
  const escapeBonus = CONFIG.score.escapeBonus
  return {
    ...state,
    phase: 'won',
    escapeStage: 'escaped',
    timeBonus,
    stealthBonus,
    escapeBonus,
    score: state.score + timeBonus + stealthBonus + escapeBonus,
  }
}

/** Tagger role catches a survivor -> mutates them into a giant infected tagger. */
export function recordInfection(state: RunState): { state: RunState; allInfected: boolean; points: number } {
  if (state.phase !== 'playing') return { state, allInfected: false, points: 0 }
  const survivorsAlive = Math.max(0, state.survivorsAlive - 1)
  const infectedCount = state.infectedCount + 1
  const infections = state.role === 'tagger' ? state.infections + 1 : state.infections
  const points = state.role === 'tagger' ? CONFIG.score.infection : 0
  const allInfected = state.role === 'tagger' && survivorsAlive <= 0
  const timeBonus = allInfected ? Math.ceil(state.timeLeft) * CONFIG.score.timeBonus : state.timeBonus
  const escapeBonus = allInfected ? CONFIG.score.escapeBonus : state.escapeBonus
  return {
    points,
    allInfected,
    state: {
      ...state,
      survivorsAlive,
      infectedCount,
      infections,
      timeBonus,
      escapeBonus,
      score: state.score + points + (allInfected ? timeBonus + escapeBonus : 0),
      phase: allInfected ? 'won' : state.phase,
    },
  }
}

/** Player survivor gets caught by the Stalker -> bisection cutscene -> lost run. */
export function catchPlayer(state: RunState): RunState {
  if (state.phase !== 'playing' || state.invulnerable > 0) return state
  return {
    ...state,
    lives: 0,
    phase: 'lost',
    loseReason: 'caught',
    survivorsAlive: Math.max(0, state.survivorsAlive - 1),
    infectedCount: state.infectedCount + 1,
  }
}

/** Activate participant vision-peeking item. */
export function triggerVisionPeek(state: RunState, targetName: string, duration = 5.5): { state: RunState; activated: boolean } {
  if (state.phase !== 'playing' || state.visionCharges <= 0 || state.visionTimer > 0) {
    return { state, activated: false }
  }
  return {
    activated: true,
    state: {
      ...state,
      visionCharges: state.visionCharges - 1,
      visionTimer: duration,
      visionTargetName: targetName,
    },
  }
}

export function stars(state: RunState): 0 | 1 | 2 | 3 {
  if (state.phase !== 'won') return 0
  let n = 1
  if (state.timeLeft >= CONFIG.run.seconds * 0.35) n += 1
  if (state.battery > 15 || state.role === 'tagger') n += 1
  return n as 1 | 2 | 3
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
