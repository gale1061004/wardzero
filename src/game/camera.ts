import * as THREE from 'three'
import { CONFIG } from './config'

const C = CONFIG.camera

/** Preserve horizontal visibility on portrait viewports without changing landscape or square FOV. */
export function effectiveFov(baseFov: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= 1) return baseFov
  const vertical = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov * 0.5)) / aspect))
  const ceiling = baseFov >= 100 ? baseFov : baseFov + (100 - baseFov) * 0.8
  return Math.max(baseFov, Math.min(vertical, ceiling))
}

/**
 * First-person claustrophobic horror camera.
 * Supports smooth mouse/stick/touch look, realistic wet-floor head-bob, breath sway,
 * jumpscare trauma shake, hiding peek angle, and cinematic cutscenes (bisection, melting, car mirror).
 */
export class FirstPersonCamera {
  readonly camera = new THREE.PerspectiveCamera(C.fov, 1, 0.08, 160)
  yaw = Math.PI
  pitch = 0
  private shake = 0
  private bobPhase = 0
  private currentEyeY = CONFIG.player.eyeHeight
  private lastYaw = Math.PI
  private lastPitch = 0
  readonly velocity = { x: 0, y: 0 }

  addShake(amount: number): void {
    this.shake = Math.min(1.4, this.shake + amount)
  }

  reset(pos: THREE.Vector3, yaw = Math.PI): void {
    this.yaw = yaw
    this.lastYaw = yaw
    this.pitch = 0
    this.lastPitch = 0
    this.shake = 0
    this.currentEyeY = CONFIG.player.eyeHeight
    this.camera.position.set(pos.x, pos.y + this.currentEyeY, pos.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.set(0, yaw, 0)
  }

  /** Set exact world position and look target during horror cutscenes or vision-peeking! */
  setCinematic(pos: THREE.Vector3, lookAt: THREE.Vector3, fovOffset = 0, roll = 0): void {
    const targetFov = effectiveFov(C.fov + fovOffset, this.camera.aspect)
    if (Math.abs(this.camera.fov - targetFov) > 1e-2) {
      this.camera.fov = targetFov
      this.camera.updateProjectionMatrix()
    }
    this.camera.position.copy(pos)
    this.camera.lookAt(lookAt)
    if (Math.abs(roll) > 0.001) this.camera.rotateZ(roll)
    this.velocity.x *= 0.85
    this.velocity.y *= 0.85
  }

  update(
    target: THREE.Vector3,
    look: { x: number; y: number },
    frameSeconds: number,
    opts: { speed?: number; sprinting?: boolean; crouching?: boolean; hiding?: boolean; reducedMotion?: boolean; fear?: number } = {},
  ): void {
    const sprintBoost = opts.sprinting ? 5.5 : 0
    const fearNarrow = (opts.fear ?? 0) * -4.0
    const targetFov = effectiveFov(C.fov + sprintBoost + fearNarrow, this.camera.aspect)
    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, frameSeconds)
    if (Math.abs(this.camera.fov - nextFov) > 1e-3) {
      this.camera.fov = nextFov
      this.camera.updateProjectionMatrix()
    }

    this.yaw -= look.x
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y, C.minPitch, C.maxPitch)

    // Smooth angular velocity for directional Motion Blur pass
    const dyaw = this.yaw - this.lastYaw
    const dpitch = this.pitch - this.lastPitch
    this.lastYaw = this.yaw
    this.lastPitch = this.pitch
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, dyaw * 0.45, 10, frameSeconds)
    this.velocity.y = THREE.MathUtils.damp(this.velocity.y, dpitch * 0.45, 10, frameSeconds)

    const wantedEye = opts.crouching ? CONFIG.player.crouchEyeHeight : CONFIG.player.eyeHeight
    this.currentEyeY = THREE.MathUtils.damp(this.currentEyeY, wantedEye, 10, frameSeconds)

    const moveSpd = opts.speed ?? 0
    let bobY = 0
    let bobX = 0
    if (!opts.reducedMotion) {
      if (moveSpd > 0.35 && !opts.hiding) {
        this.bobPhase += frameSeconds * (opts.sprinting ? 12.8 : 7.8)
        const amp = opts.sprinting ? 0.065 : 0.032
        bobY = Math.sin(this.bobPhase * 2) * amp
        bobX = Math.cos(this.bobPhase) * amp * 0.55
      } else {
        this.bobPhase += frameSeconds * 1.4
        bobY = Math.sin(this.bobPhase) * 0.009
      }
    }

    const rightX = Math.cos(this.yaw)
    const rightZ = -Math.sin(this.yaw)
    this.camera.position.set(
      target.x + rightX * bobX,
      target.y + this.currentEyeY + bobY,
      target.z + rightZ * bobX,
    )

    this.camera.rotation.order = 'YXZ'
    let rx = this.pitch
    let ry = this.yaw
    let rz = 0
    if (this.shake > 0 && !opts.reducedMotion) {
      const s = this.shake * this.shake * 0.09
      rx += (Math.random() - 0.5) * s
      ry += (Math.random() - 0.5) * s
      rz += (Math.random() - 0.5) * s * 0.8
    }
    this.camera.rotation.set(rx, ry, rz)
    this.shake = Math.max(0, this.shake - frameSeconds * 2.2)
  }
}

export { FirstPersonCamera as FollowCamera }
