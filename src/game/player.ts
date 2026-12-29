import * as THREE from 'three'
import { RAPIER, type Physics } from '../engine/physics'
import { CONFIG } from './config'
import type { HidingSpot } from './world'

export type PlayerIntent = {
  moveX: number
  moveY: number
  sprint: boolean
  crouch: boolean
}

const P = CONFIG.player
const UP = new THREE.Vector3(0, 1, 0)

/**
 * First-person psychological horror player controller on Rapier KinematicCharacterController.
 * Features:
 * - No weapons: only sneaking, sprinting (limited stamina), holding breath, and hiding in lockers/behind doors
 * - Camera-attached Volumetric Flashlight (SpotLight with soft shadows + soft additive cone + sputtering low-battery flicker!)
 */
export class Player {
  readonly root = new THREE.Group()
  readonly body: RAPIER.RigidBody
  readonly collider: RAPIER.Collider
  readonly velocity = new THREE.Vector3()
  readonly flashlight: THREE.SpotLight
  readonly flashTarget = new THREE.Object3D()
  readonly flashCone: THREE.Mesh
  grounded = true
  hidingSpot: HidingSpot | null = null
  private preHidePos = new THREE.Vector3()
  private readonly controller: RAPIER.KinematicCharacterController
  private stepDist = 0

  constructor(physics: Physics, scene: THREE.Scene, spawn: THREE.Vector3) {
    const world = physics.world
    const cy = spawn.y + P.halfHeight + P.radius
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, cy, spawn.z))
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(P.halfHeight, P.radius).setFriction(0), this.body)
    this.controller = world.createCharacterController(0.03)
    this.controller.enableAutostep(0.35, 0.2, false)
    this.controller.enableSnapToGround(0.35)

    this.root.position.set(spawn.x, spawn.y, spawn.z)
    physics.bind(this.body, new THREE.Object3D()) // Manual floor-offset sync in step()

    // Volumetric Claustrophobic Flashlight
    this.flashlight = new THREE.SpotLight('#e6f4ea', 26, 26, Math.PI / 5.4, 0.52, 1.35)
    this.flashlight.castShadow = true
    this.flashlight.shadow.mapSize.set(1024, 1024)
    this.flashlight.shadow.camera.near = 0.25
    this.flashlight.shadow.camera.far = 26
    this.flashlight.shadow.bias = -0.0005
    this.flashlight.target = this.flashTarget
    scene.add(this.flashlight, this.flashTarget)

    // Subtle additive volumetric beam cone around the flashlight ray
    const coneGeo = new THREE.ConeGeometry(2.1, 8.5, 20, 1, true)
    coneGeo.translate(0, -4.25, 0)
    coneGeo.rotateX(Math.PI * 0.5)
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uIntensity: { value: 0.1 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float fade = smoothstep(0.0, 0.92, clamp(vUv.y, 0.0, 1.0));
          float a = clamp(fade * uIntensity, 0.0, 0.22);
          gl_FragColor = vec4(vec3(0.76, 0.92, 0.86) * a, a);
        }
      `,
    })
    this.flashCone = new THREE.Mesh(coneGeo, coneMat)
    this.flashCone.renderOrder = 4
    scene.add(this.flashCone)
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z)
  }

  enterHide(spot: HidingSpot): void {
    this.preHidePos.copy(this.root.position)
    this.hidingSpot = spot
    if (spot.doorPivot) spot.doorPivot.rotation.y = 0 // Slam ward door shut behind you!
    this.teleport(spot.insidePos)
  }

  exitHide(): void {
    if (!this.hidingSpot) return
    const spot = this.hidingSpot
    if (spot.doorPivot) spot.doorPivot.rotation.y = -1.25
    this.hidingSpot = null
    this.teleport(this.preHidePos.distanceTo(spot.interactPos) < 2.5 ? spot.interactPos : this.preHidePos)
  }

  step(
    dt: number,
    intent: PlayerIntent,
    cameraYaw: number,
    opts: { maxSpeed: number; canSprint: boolean; isTagger: boolean },
  ): { stepped: boolean; sprinting: boolean } {
    if (this.hidingSpot) {
      this.velocity.set(0, 0, 0)
      return { stepped: false, sprinting: false }
    }

    const forward = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw))
    const right = new THREE.Vector3().crossVectors(forward, UP)
    const wish = new THREE.Vector3().addScaledVector(right, intent.moveX).addScaledVector(forward, intent.moveY)
    const wishLen = Math.min(1, wish.length())
    if (wishLen > 0.01) wish.normalize()

    const sprinting = intent.sprint && opts.canSprint && !intent.crouch && wishLen > 0.25
    let speed = opts.isTagger ? P.taggerSpeed : sprinting ? P.sprintSpeed : intent.crouch ? P.walkSpeed * 0.56 : opts.maxSpeed
    speed *= wishLen

    const k = 1 - Math.exp(-(P.acceleration / 5) * dt)
    this.velocity.x += (wish.x * speed - this.velocity.x) * k
    this.velocity.z += (wish.z * speed - this.velocity.z) * k
    this.velocity.y = -1.2

    const desired = new THREE.Vector3(this.velocity.x * dt, this.velocity.y * dt, this.velocity.z * dt)
    this.controller.computeColliderMovement(this.collider, desired)
    const moved = this.controller.computedMovement()
    this.grounded = this.controller.computedGrounded()

    const cur = this.body.translation()
    const next = { x: cur.x + moved.x, y: Math.max(P.halfHeight + P.radius, cur.y + moved.y), z: cur.z + moved.z }
    this.body.setNextKinematicTranslation(next)
    this.root.position.set(next.x, next.y - (P.halfHeight + P.radius), next.z)

    const flatMoved = Math.hypot(moved.x, moved.z)
    this.stepDist += flatMoved
    const stride = sprinting ? 1.85 : 1.45
    let stepped = false
    if (this.stepDist >= stride) {
      this.stepDist = 0
      stepped = true
    }
    return { stepped, sprinting }
  }

  /** Sync volumetric flashlight pose & sputtering low-battery horror flicker. */
  updateFlashlight(camera: THREE.PerspectiveCamera, on: boolean, battery: number, elapsed: number, isTagger: boolean): void {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)

    // Hold flashlight slightly to the lower-right of the eye line like a real handheld torch
    this.flashlight.position.copy(camera.position).addScaledVector(right, 0.14).addScaledVector(up, -0.14).addScaledVector(dir, 0.12)
    this.flashTarget.position.copy(this.flashlight.position).addScaledVector(dir, 14)

    let intensity = 0
    if (isTagger) {
      // Tagger has eerie crimson predator night-sight!
      this.flashlight.color.set('#ff4b58')
      this.flashlight.angle = Math.PI / 3.8
      intensity = 15
    } else if (on && battery > 0.1) {
      this.flashlight.color.set('#e4f5eb')
      this.flashlight.angle = Math.PI / 5.4
      let flick = 1.0
      if (battery < 28) {
        const s = Math.sin(elapsed * 34) * Math.sin(elapsed * 19.3)
        flick = s > 0.45 ? 0.12 : 0.72 + (battery / 28) * 0.28
      } else if (battery < 50 && Math.sin(elapsed * 13.7) > 0.96) {
        flick = 0.35
      }
      intensity = 28 * flick
    }

    this.flashlight.intensity = intensity
    this.flashCone.visible = intensity > 1.5 && !isTagger
    if (this.flashCone.visible) {
      this.flashCone.position.copy(this.flashlight.position)
      this.flashCone.quaternion.copy(camera.quaternion)
      ;((this.flashCone.material as THREE.ShaderMaterial).uniforms.uIntensity.value as number) = (intensity / 28) * 0.11
    }
  }

  teleport(to: THREE.Vector3): void {
    const cy = to.y + P.halfHeight + P.radius
    const p = { x: to.x, y: cy, z: to.z }
    this.body.setTranslation(p, true)
    this.body.setNextKinematicTranslation(p)
    this.velocity.set(0, 0, 0)
    this.root.position.set(to.x, to.y, to.z)
  }

  /** Client-only administrator movement. It deliberately bypasses Rapier and is never ranked. */
  adminStep(dt: number, moveX: number, moveY: number, yaw: number, fly: boolean): void {
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    const right = new THREE.Vector3().crossVectors(forward, UP)
    const delta = new THREE.Vector3().addScaledVector(right, moveX).addScaledVector(forward, moveY)
    if (delta.lengthSq() > 1) delta.normalize()
    const speed = fly ? 10 : 7
    this.teleport(this.root.position.clone().addScaledVector(delta, speed * dt))
  }
}
