import * as THREE from 'three'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Audio } from '../engine/audio'
import { CONFIG } from './config'
import type { HospitalMaterialSet } from './materials'
import type { HidingSpot } from './world'

export type ActorRole = 'stalker' | 'survivor' | 'infected'
export type StalkerAIState = 'shadow_tease' | 'patrol' | 'investigate' | 'door_linger' | 'chase' | 'climax_rage' | 'melting'

export type ActorClips = {
  idle?: THREE.AnimationClip
  walk?: THREE.AnimationClip
  run?: THREE.AnimationClip
}

/**
 * Detect whether the rigged hierarchy rotates local +Z into world +Y (common on Z-up biped rigs
 * such as Tripo/Mixamo where Root has quaternion [-0.5, 0.5, 0.5, 0.5]).
 */
export function detectHipVerticalAxis(root: THREE.Object3D): 'y' | 'z' {
  let axis: 'y' | 'z' = 'y'
  root.updateMatrixWorld(true)
  root.traverse(obj => {
    if (obj.name.toLowerCase() === 'hip' && obj.parent) {
      const worldQuat = new THREE.Quaternion()
      obj.parent.getWorldQuaternion(worldQuat)
      const localZInWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQuat)
      const localYInWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(worldQuat)
      if (Math.abs(localZInWorld.y) > Math.abs(localYInWorld.y)) axis = 'z'
    }
  })
  return axis
}

/**
 * Detect forward-facing yaw offset needed so the rigged character faces local +Z
 * (aligned with Actor.moveTowards atan2(vx, vz)). Uses foot-to-toe bones when present.
 */
export function detectFacingYawCorrection(root: THREE.Object3D): number {
  root.updateMatrixWorld(true)
  const pos = (name: string): THREE.Vector3 | null => {
    const found = root.getObjectByName(name)
    if (!found) return null
    const v = new THREE.Vector3()
    found.getWorldPosition(v)
    return v
  }
  const lf = pos('L_Foot')
  const lt = pos('L_ToeBase')
  const rf = pos('R_Foot')
  const rt = pos('R_ToeBase')
  if (lf && lt && rf && rt) {
    const fx = (lt.x - lf.x + (rt.x - rf.x)) * 0.5
    const fz = (lt.z - lf.z + (rt.z - rf.z)) * 0.5
    if (Math.hypot(fx, fz) > 1e-4) {
      const currentYawFromPlusZ = Math.atan2(fx, fz)
      return -currentYawFromPlusZ
    }
  }
  return 0
}

/**
 * Strip horizontal root/hip travel from an AnimationClip while preserving vertical bob
 * (works for both Y-up rigs and Z-up-under-Root rigs) so characters animate cleanly in place.
 */
export function stripRootTravel(clip: THREE.AnimationClip, verticalAxis: 'y' | 'z' = 'y'): THREE.AnimationClip {
  const cloned = clip.clone()
  for (const track of cloned.tracks) {
    if (!track.name.endsWith('.position')) continue
    const lower = track.name.toLowerCase()
    if (lower.includes('hip') || lower.includes('root') || lower.includes('pelvis') || lower.includes('armature')) {
      const vals = track.values
      if (vals.length >= 3) {
        const isHip = lower.includes('hip') || lower.includes('pelvis')
        if (isHip && verticalAxis === 'z') {
          // Z-up Hip under rotated Root: local X & Y are horizontal; local Z is vertical bob.
          for (let i = 0; i < vals.length; i += 3) {
            vals[i] = 0
            vals[i + 1] = 0
          }
        } else {
          const x0 = vals[0]
          const z0 = vals[2]
          for (let i = 0; i < vals.length; i += 3) {
            vals[i] = x0
            vals[i + 2] = z0
          }
        }
      }
    }
  }
  return cloned
}

function normalizeAndPinModel(model: THREE.Object3D, targetHeight: number, facingYawOffset: number): THREE.Group {
  const holder = new THREE.Group()
  const orient = new THREE.Group()
  model.position.set(0, 0, 0)
  model.rotation.set(0, 0, 0)
  model.scale.set(1, 1, 1)
  orient.rotation.y = facingYawOffset
  orient.add(model)
  orient.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(orient)
  const size = box.getSize(new THREE.Vector3())
  const h = Math.max(0.01, size.y)
  const scale = targetHeight / h
  orient.scale.setScalar(scale)
  orient.updateMatrixWorld(true)

  const scaledBox = new THREE.Box3().setFromObject(orient)
  const center = scaledBox.getCenter(new THREE.Vector3())
  // Pin feet exactly to y = 0 and center XZ at logical root origin (0, 0, 0) with front facing +Z.
  orient.position.set(-center.x, -scaledBox.min.y, -center.z)
  model.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (mesh.isMesh) {
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
    }
  })
  holder.add(orient)
  return holder
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2)
  if (diff > Math.PI) diff -= Math.PI * 2
  if (diff < -Math.PI) diff += Math.PI * 2
  return diff
}

/**
 * Fallback procedural humanoid figure shown only if a GLB is still streaming in.
 * Replaced immediately once Highest-Quality rigged GLBs attach.
 */
function buildFallbackActor(role: ActorRole, mats: HospitalMaterialSet): THREE.Group {
  const g = new THREE.Group()
  const isMonster = role !== 'survivor'
  const bodyMat = isMonster ? mats.sssFlesh : mats.darkWoodDoor
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(isMonster ? 0.24 : 0.22, isMonster ? 0.95 : 0.72, 6, 12), bodyMat)
  torso.position.y = isMonster ? 1.25 : 1.05
  torso.castShadow = true
  g.add(torso)
  const head = new THREE.Mesh(new THREE.SphereGeometry(isMonster ? 0.2 : 0.17, 12, 12), bodyMat)
  head.position.y = isMonster ? 1.92 : 1.62
  head.scale.set(0.88, 1.15, 0.92)
  g.add(head)
  if (isMonster) {
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#ff1e2e' })
    for (const sx of [-0.06, 0.06]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), eyeMat)
      eye.position.set(sx, 1.95, 0.15)
      g.add(eye)
    }
  }
  return g
}

function limb(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const axis = b.clone().sub(a)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius, axis.length(), 8, 1), material)
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize())
  mesh.castShadow = true
  return mesh
}

function buildGrotesqueOverlay(mats: HospitalMaterialSet): THREE.Group {
  const g = new THREE.Group()
  const flesh = mats.sssFlesh.clone()
  flesh.color.set('#35151b'); flesh.roughness = 0.28; flesh.emissive = new THREE.Color('#210208'); flesh.emissiveIntensity = 0.4
  const bone = new THREE.MeshStandardMaterial({ color: '#b7a69a', roughness: 0.62 })
  const voidMat = new THREE.MeshStandardMaterial({ color: '#080306', roughness: 0.9 })
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#ff1730' })
  g.add(limb(new THREE.Vector3(-0.48, 1.52, 0), new THREE.Vector3(-0.98, 1.08, 0.1), 0.16, flesh))
  g.add(limb(new THREE.Vector3(-0.98, 1.08, 0.1), new THREE.Vector3(-1.42, 0.35, 0.24), 0.11, flesh))
  g.add(limb(new THREE.Vector3(0.48, 1.48, 0), new THREE.Vector3(0.88, 1.02, -0.08), 0.13, flesh))
  g.add(limb(new THREE.Vector3(0.88, 1.02, -0.08), new THREE.Vector3(1.22, 0.58, 0.38), 0.085, flesh))
  g.add(limb(new THREE.Vector3(1.22, 0.58, 0.38), new THREE.Vector3(1.43, 0.12, 0.12), 0.055, bone))
  for (let i = 0; i < 6; i += 1) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12 - i * 0.008, 0.42, 6), bone)
    spike.position.set(0, 0.72 + i * 0.24, -0.34 - i * 0.018); spike.rotation.x = -Math.PI * 0.5; g.add(spike)
  }
  for (const x of [-0.18, 0.18]) for (let i = 0; i < 3; i += 1) g.add(limb(new THREE.Vector3(x, 1.24 - i * 0.13, 0.16), new THREE.Vector3(x * 1.9, 1.16 - i * 0.13, 0.3), 0.035, bone))
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.31, 12, 8), voidMat)
  mask.position.set(0, 1.98, 0.16); mask.scale.set(0.82, 1.12, 0.55); g.add(mask)
  for (const x of [-0.105, 0.105]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), eyeMat); eye.position.set(x, 2.03, 0.42); g.add(eye) }
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.38, 7), bone); jaw.position.set(0, 1.72, 0.24); jaw.rotation.x = Math.PI; g.add(jaw)
  return g
}

export class Actor {
  readonly root = new THREE.Group()
  readonly visualPivot = new THREE.Group()
  readonly velocity = new THREE.Vector3()
  role: ActorRole
  readonly id: string
  readonly name: string
  yaw = 0
  baseHeight: number
  targetScale = 1
  currentScale = 1
  aiState: StalkerAIState = 'patrol'
  waypointIndex = 0
  targetPos = new THREE.Vector3()
  stateTimer = 0
  breathTimer = 1.5
  stepTimer = 0.4
  lingerDoor: HidingSpot | null = null
  /** Survivors hold a dim volumetric flashlight cone visible from down the hallway. */
  botBeam: THREE.Mesh | null = null
  /** Mutated / climax monsters emit an eerie crimson SSS aura light. */
  terrorLight: THREE.PointLight | null = null

  private mixer: THREE.AnimationMixer | null = null
  private actions: Partial<Record<'idle' | 'walk' | 'run', THREE.AnimationAction>> = {}
  private activeClip: 'idle' | 'walk' | 'run' | null = null
  private currentModel: THREE.Object3D | null = null
  private grotesqueOverlay: THREE.Group | null = null
  private readonly mats: HospitalMaterialSet

  constructor(
    id: string,
    name: string,
    role: ActorRole,
    spawn: THREE.Vector3,
    mats: HospitalMaterialSet,
  ) {
    this.id = id
    this.name = name
    this.role = role
    this.mats = mats
    this.baseHeight = role === 'survivor' ? 1.72 : 2.15
    this.root.position.copy(spawn)
    this.root.add(this.visualPivot)

    this.currentModel = buildFallbackActor(role, mats)
    this.visualPivot.add(this.currentModel)
    if (role !== 'survivor') this.addGrotesqueOverlay()

    if (role === 'survivor') {
      const coneGeo = new THREE.ConeGeometry(0.95, 5.2, 14, 1, true)
      coneGeo.translate(0, -2.6, 0)
      const coneMat = new THREE.MeshBasicMaterial({
        color: '#b8e0d0',
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
      const beam = new THREE.Mesh(coneGeo, coneMat)
      beam.position.set(0, 1.32, 0.25)
      beam.rotation.x = -Math.PI * 0.5 + 0.08
      this.root.add(beam)
      this.botBeam = beam
    } else if (role === 'stalker') {
      const red = new THREE.PointLight('#b80c18', 1.2, 5.5, 2)
      red.position.set(0, 1.65, 0.2)
      this.root.add(red)
      this.terrorLight = red
    }
  }

  /**
   * Attach a Highest-Quality rigged GLB via SkeletonUtils.clone() with its own AnimationMixer.
   */
  attachRiggedGltf(gltf: GLTF, clips: ActorClips, grotesqueTint = false): void {
    if (this.currentModel) {
      this.visualPivot.remove(this.currentModel)
      this.currentModel = null
    }
    this.mixer?.stopAllAction()
    this.mixer = null
    this.actions = {}
    this.activeClip = null

    const cloned = SkeletonUtils.clone(gltf.scene)
    const verticalAxis = detectHipVerticalAxis(cloned)
    const facingYawOffset = detectFacingYawCorrection(cloned)
    if (grotesqueTint) {
      cloned.traverse(obj => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        const apply = (m: THREE.Material) => {
          const copy = m.clone()
          if (copy instanceof THREE.MeshStandardMaterial) {
            copy.color.multiply(new THREE.Color('#c88284'))
            copy.emissive = new THREE.Color('#38050a')
            copy.emissiveIntensity = 0.42
            copy.roughness = Math.min(copy.roughness, 0.34)
          }
          return copy
        }
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(apply) : apply(mesh.material)
      })
    }

    const pinned = normalizeAndPinModel(cloned, this.baseHeight, facingYawOffset)
    this.visualPivot.add(pinned)
    this.currentModel = pinned
    if (this.role !== 'survivor' || grotesqueTint) this.addGrotesqueOverlay()

    const mixer = new THREE.AnimationMixer(cloned)
    this.mixer = mixer
    const addClip = (key: 'idle' | 'walk' | 'run', clip?: THREE.AnimationClip) => {
      if (!clip) return
      const act = mixer.clipAction(stripRootTravel(clip, verticalAxis))
      act.setLoop(THREE.LoopRepeat, Infinity)
      this.actions[key] = act
    }
    addClip('idle', clips.idle ?? gltf.animations[0])
    addClip('walk', clips.walk ?? gltf.animations[1] ?? clips.idle ?? gltf.animations[0])
    addClip('run', clips.run ?? gltf.animations[2] ?? clips.walk ?? gltf.animations[0])
    this.playClip('idle', 0)
  }

  private addGrotesqueOverlay(): void {
    if (this.grotesqueOverlay) this.visualPivot.remove(this.grotesqueOverlay)
    this.grotesqueOverlay = buildGrotesqueOverlay(this.mats)
    this.grotesqueOverlay.renderOrder = 3
    this.visualPivot.add(this.grotesqueOverlay)
  }

  /** Mutate a caught survivor into a taller, grotesque infected tagger! */
  mutateIntoTagger(stalkerGltf?: GLTF, stalkerClips?: ActorClips): void {
    this.role = 'infected'
    this.aiState = 'chase'
    this.baseHeight = 2.12
    this.targetScale = CONFIG.stalker.mutatedScale
    if (this.botBeam) {
      this.root.remove(this.botBeam)
      this.botBeam = null
    }
    if (stalkerGltf && stalkerClips) {
      this.attachRiggedGltf(stalkerGltf, stalkerClips, true)
    } else if (this.currentModel) {
      this.visualPivot.remove(this.currentModel)
      this.currentModel = buildFallbackActor('infected', this.mats)
      this.visualPivot.add(this.currentModel)
    }
  }

  /** Trigger Escape Climax metamorphosis: even larger, more grotesque, glowing crimson rage! */
  enterClimaxRage(): void {
    this.aiState = 'climax_rage'
    this.targetScale = CONFIG.stalker.climaxScale
    if (this.terrorLight) {
      this.terrorLight.intensity = 3.6
      this.terrorLight.distance = 9.5
    }
    this.visualPivot.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      const tint = (m: THREE.Material) => {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.emissive = new THREE.Color('#5a060e')
          m.emissiveIntensity = 0.65
          m.roughness = Math.min(m.roughness, 0.25)
        }
      }
      if (Array.isArray(mesh.material)) mesh.material.forEach(tint)
      else tint(mesh.material)
    })
  }

  playClip(name: 'idle' | 'walk' | 'run', fade = 0.22): void {
    const next = this.actions[name]
    if (!next || this.activeClip === name) return
    const prev = this.activeClip ? this.actions[this.activeClip] : undefined
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play()
    if (prev && fade > 0) prev.crossFadeTo(next, fade, true)
    else if (prev) prev.stop()
    this.activeClip = name
  }

  /**
   * Move smoothly along the hospital floor, face actual horizontal travel direction (+Z forward),
   * and select idle/walk/run clip by actual ground speed.
   */
  moveTowards(target: THREE.Vector3, speed: number, dt: number, canWalk: (x: number, z: number) => boolean): number {
    const dx = target.x - this.root.position.x
    const dz = target.z - this.root.position.z
    const dist = Math.hypot(dx, dz)
    if (dist < 0.12 || speed <= 0.01) {
      this.velocity.set(0, 0, 0)
      return dist
    }
    const nx = dx / dist
    const nz = dz / dist
    const step = Math.min(dist, speed * dt)
    const nextX = this.root.position.x + nx * step
    const nextZ = this.root.position.z + nz * step

    let movedX = 0
    let movedZ = 0
    if (canWalk(nextX, nextZ)) {
      movedX = nextX - this.root.position.x
      movedZ = nextZ - this.root.position.z
      this.root.position.x = nextX
      this.root.position.z = nextZ
    } else if (canWalk(nextX, this.root.position.z)) {
      movedX = nextX - this.root.position.x
      this.root.position.x = nextX
    } else if (canWalk(this.root.position.x, nextZ)) {
      movedZ = nextZ - this.root.position.z
      this.root.position.z = nextZ
    }

    this.velocity.set(movedX / Math.max(dt, 1e-4), 0, movedZ / Math.max(dt, 1e-4))
    const actualSpeed = Math.hypot(this.velocity.x, this.velocity.z)
    if (actualSpeed > 0.25) {
      // Standard biped GLBs face +Z; atan2(vx, vz) aligns +Z straight along horizontal velocity!
      const desiredYaw = Math.atan2(this.velocity.x, this.velocity.z)
      this.yaw += shortestAngleDiff(this.yaw, desiredYaw) * Math.min(1, dt * 10)
      this.root.rotation.y = this.yaw
    }
    return dist
  }

  /** Face a specific world point (e.g. facing the door while turning the knob). */
  facePoint(point: THREE.Vector3, dt: number): void {
    const dx = point.x - this.root.position.x
    const dz = point.z - this.root.position.z
    if (Math.hypot(dx, dz) < 0.05) return
    const desired = Math.atan2(dx, dz)
    this.yaw += shortestAngleDiff(this.yaw, desired) * Math.min(1, dt * 8)
    this.root.rotation.y = this.yaw
  }

  animate(dt: number, elapsed: number, audio: Audio, listenerPos: THREE.Vector3, listenerYaw: number): void {
    // Smooth scale growth when mutating or entering Escape Climax!
    this.currentScale = THREE.MathUtils.damp(this.currentScale, this.targetScale, 3.5, dt)
    if (this.aiState !== 'melting') {
      // Grotesque organic breathing twitch during climax rage
      const pulse = this.aiState === 'climax_rage' ? 1 + Math.sin(elapsed * 9) * 0.035 : 1
      this.visualPivot.scale.set(this.currentScale * pulse, this.currentScale, this.currentScale * pulse)
      if (this.grotesqueOverlay) this.grotesqueOverlay.rotation.z = Math.sin(elapsed * 3.4) * (this.aiState === 'climax_rage' ? 0.035 : 0.015)
    }

    const spd = Math.hypot(this.velocity.x, this.velocity.z)
    if (this.mixer) {
      if (spd > 3.9) {
        this.playClip('run', 0.18)
        const act = this.actions.run
        if (act) act.timeScale = Math.min(1.65, spd / 4.2)
      } else if (spd > 0.35) {
        this.playClip('walk', 0.22)
        const act = this.actions.walk
        if (act) act.timeScale = Math.max(0.75, Math.min(1.45, spd / 2.6))
      } else {
        this.playClip('idle', 0.28)
      }
      this.mixer.update(dt)
    } else {
      // Clean fallback walk bob only before rigged GLB finishes streaming
      this.visualPivot.position.y = spd > 0.3 ? Math.abs(Math.sin(elapsed * 8)) * 0.08 : Math.sin(elapsed * 2) * 0.02
    }

    // Spatial stereo-panned footsteps & guttural behind-wall breathing
    const dist = this.root.position.distanceTo(listenerPos)
    if (dist < 22 && this.aiState !== 'melting') {
      const dx = this.root.position.x - listenerPos.x
      const dz = this.root.position.z - listenerPos.z
      const rightX = Math.cos(listenerYaw)
      const rightZ = -Math.sin(listenerYaw)
      const pan = THREE.MathUtils.clamp((dx * rightX + dz * rightZ) / Math.max(2, dist), -0.9, 0.9)
      const att = Math.max(0, 1 - dist / 22)

      if (spd > 0.6) {
        this.stepTimer -= dt
        if (this.stepTimer <= 0) {
          this.stepTimer = spd > 4.2 ? 0.34 : 0.58
          audio.play('footsteps_wet', {
            volume: att * (this.role === 'survivor' ? 0.32 : 0.72),
            pan,
            rate: this.role === 'survivor' ? 1.1 : 0.78 + Math.random() * 0.14,
          })
        }
      }

      if (this.role !== 'survivor') {
        this.breathTimer -= dt
        if (this.breathTimer <= 0) {
          this.breathTimer = this.aiState === 'climax_rage' ? 2.4 : 4.2 + Math.random() * 2.5
          audio.play('monster_breath', {
            volume: att * (this.aiState === 'door_linger' ? 1.0 : 0.65),
            pan,
            rate: this.aiState === 'climax_rage' ? 0.82 : 0.94,
          })
        }
      }
    }
  }

  /** First-person eye position for the Participant Vision-Peeking item! */
  getVisionPose(): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const eyeY = this.baseHeight * this.currentScale * 0.84
    const pos = this.root.position.clone().add(new THREE.Vector3(0, eyeY, 0))
    const fwd = new THREE.Vector3(Math.sin(this.yaw), -0.06, Math.cos(this.yaw))
    const lookAt = pos.clone().addScaledVector(fwd, 6)
    return { pos, lookAt }
  }
}
