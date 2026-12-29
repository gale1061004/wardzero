/**
 * Ward Zero: Silence — centralized gameplay tuning.
 * Source defaults remain immutable for Tweak Reset and Save with Manus.
 */
export const DEFAULT_CONFIG = {
  run: {
    seconds: 240,
    lives: 1,
    generatorsTotal: 3,
    botCount: 3,
    invulnerable: 1.4,
    killY: -12,
  },
  score: {
    generator: 400,
    infection: 500,
    escapeBonus: 1200,
    timeBonus: 18,
    stealthBonus: 350,
  },
  player: {
    radius: 0.36,
    halfHeight: 0.56,
    eyeHeight: 1.62,
    crouchEyeHeight: 1.12,
    walkSpeed: 4.2,
    sprintSpeed: 7.1,
    taggerSpeed: 5.6,
    acceleration: 38,
    airControl: 0.35,
    jumpSpeed: 6.0,
    gravity: -26,
    lowJumpGravity: -42,
    maxFall: -30,
    coyoteTime: 0.1,
    jumpBuffer: 0.1,
    dashSpeed: 10,
    dashTime: 0.16,
    dashCooldown: 1.2,
    turnSpeed: 14,
    staminaMax: 100,
    staminaDrain: 24,
    staminaRecover: 16,
    batteryMax: 100,
    batteryDrain: 2.1,
    breathMax: 100,
    breathDrain: 28,
    breathRecover: 22,
  },
  camera: {
    distance: 0.01,
    height: 1.62,
    minPitch: -1.15,
    maxPitch: 1.15,
    follow: 14,
    /** Narrow claustrophobic horror FOV (widens automatically on portrait phones via effectiveFov). */
    fov: 58,
  },
  stalker: {
    patrolSpeed: 2.8,
    investigateSpeed: 4.1,
    chaseSpeed: 5.15,
    /** Escape climax: monster grows larger, more grotesque, and slightly faster! */
    climaxScale: 1.45,
    climaxSpeed: 5.75,
    /** Mutated infected participant becomes taller and terrifying. */
    mutatedScale: 1.28,
    mutatedSpeed: 4.85,
    captureRange: 1.55,
    hearingRange: 15,
    visionRange: 13.5,
    silenceDropRange: 12.5,
  },
} as const

type MutableConfig<T> = {
  -readonly [K in keyof T]: T[K] extends number ? number : T[K] extends object ? MutableConfig<T[K]> : T[K]
}
export const CONFIG: MutableConfig<typeof DEFAULT_CONFIG> = structuredClone(DEFAULT_CONFIG)
