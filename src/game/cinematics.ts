import * as THREE from 'three'
import type { Audio } from '../engine/audio'
import type { FirstPersonCamera } from './camera'
import { CONFIG } from './config'
import type { HorrorFx } from './fx'
import type { HospitalMaterialSet } from './materials'
import type { Actor } from './actors'

export type CinematicKind = 'bisect' | 'escape_sequence'

export type CinematicSubtitle = {
  title: string
  line: string
}

/**
 * Real-time 3D Horror Cutscene & Jumpscare Director for Ward Zero: Silence.
 *
 * 1. Bisection Capture + Giant Grotesque Mutation Cutscene ("몸이 반갈죽이 되는 영상"):
 *    Monster lunges at camera -> violent crimson slash & 3D upper/lower body bisection split
 *    with arterial blood fountain -> victim mutates and rises 1.35x larger & grotesque!
 *
 * 2. Escape Climax Ending Sequence:
 *    Phase A (0..4.4s): Vaulting over the North barbed-wire fence -> turning back as the giant
 *    enraged monster slams into the fence and HORRIFICALLY MELTS DOWN into boiling acidic sludge!
 *    Phase B (4.4..10.4s): Climbing into the getaway Korean ambulance -> engine roars ->
 *    live rear-facing WebGLRenderTarget renders into the 3D driver-side WING MIRROR showing the
 *    abandoned hospital shrinking and vanishing into pitch-black nocturnal fog!!
 */
export class CinematicDirector {
  active: CinematicKind | null = null
  elapsed = 0
  duration = 0
  bloodOverlay = 0
  private onDone?: () => void
  private onSubtitle?: (sub: CinematicSubtitle | null) => void

  // Bisection 3D props
  private bisectGroup = new THREE.Group()
  private upperHalf!: THREE.Group
  private lowerHalf!: THREE.Group
  private mutantShadow!: THREE.Group

  // Melting puddle prop at perimeter fence
  private meltPool!: THREE.Mesh
  private meltBubbles: THREE.Mesh[] = []

  // Getaway ambulance interior & LIVE 3D SIDE MIRROR!
  private cabinGroup = new THREE.Group()
  private mirrorCamera = new THREE.PerspectiveCamera(48, 1.35, 0.2, 120)
  private mirrorTarget: THREE.WebGLRenderTarget
  private mirrorPlane!: THREE.Mesh
  private mirrorHospitalAnchor = new THREE.Vector3(0, 2.6, -15)
  private vanStartPos = new THREE.Vector3(0, 0, -28.5)
  private phaseTriggered = new Set<string>()
  private targetStalker: Actor | null = null

  constructor(
    private readonly scene: THREE.Scene,
    private readonly mats: HospitalMaterialSet,
    private readonly fx: HorrorFx,
    private readonly audio: Audio,
  ) {
    this.mirrorTarget = new THREE.WebGLRenderTarget(384, 288, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    })
    this.buildBisectionProps()
    this.buildMeltPool()
    this.buildEscapeCabinAndSideMirror()
  }

  private buildBisectionProps(): void {
    this.bisectGroup.visible = false
    const darkJacket = new THREE.MeshStandardMaterial({ color: '#27302a', roughness: 0.85 })
    const scrubPants = new THREE.MeshStandardMaterial({ color: '#586966', roughness: 0.88 })

    // Upper bisected body half (torso + head + exposed crimson cross-section)
    this.upperHalf = new THREE.Group()
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.56, 12), darkJacket)
    chest.position.y = 0.28
    this.upperHalf.add(chest)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), new THREE.MeshStandardMaterial({ color: '#8f7b72', roughness: 0.65 }))
    head.position.y = 0.72
    this.upperHalf.add(head)
    const upperCut = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 12), this.mats.meltSludge)
    upperCut.position.y = 0.02
    this.upperHalf.add(upperCut)
    this.bisectGroup.add(this.upperHalf)

    // Lower bisected body half (pelvis + legs + exposed crimson cross-section)
    this.lowerHalf = new THREE.Group()
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.3, 12), scrubPants)
    pelvis.position.y = 0.82
    this.lowerHalf.add(pelvis)
    for (const sx of [-0.11, 0.11]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.78, 10), scrubPants)
      leg.position.set(sx, 0.39, 0)
      this.lowerHalf.add(leg)
    }
    const lowerCut = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 12), this.mats.meltSludge)
    lowerCut.position.y = 0.96
    this.lowerHalf.add(lowerCut)
    this.bisectGroup.add(this.lowerHalf)

    // Rising mutated giant silhouette emerging out of the crimson gore!
    this.mutantShadow = new THREE.Group()
    const spine = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 1.35, 8, 12), this.mats.sssFlesh)
    spine.position.y = 1.45
    this.mutantShadow.add(spine)
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), this.mats.sssFlesh)
    skull.scale.set(0.84, 1.26, 0.94)
    skull.position.set(0, 2.35, 0.1)
    this.mutantShadow.add(skull)
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#ff1528' })
    for (const sx of [-0.075, 0.075]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), eyeMat)
      e.position.set(sx, 2.39, 0.3)
      this.mutantShadow.add(e)
    }
    const redGlow = new THREE.PointLight('#d90c1c', 4.5, 7, 2)
    redGlow.position.set(0, 1.8, 0.6)
    this.mutantShadow.add(redGlow)
    this.mutantShadow.visible = false
    this.bisectGroup.add(this.mutantShadow)

    this.scene.add(this.bisectGroup)
  }

  private buildMeltPool(): void {
    const geo = new THREE.CylinderGeometry(1.8, 2.2, 0.09, 24)
    this.meltPool = new THREE.Mesh(geo, this.mats.meltSludge)
    this.meltPool.visible = false
    this.scene.add(this.meltPool)

    for (let i = 0; i < 10; i += 1) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.14 + (i % 3) * 0.06, 10, 10), this.mats.meltSludge)
      b.visible = false
      this.meltBubbles.push(b)
      this.scene.add(b)
    }
  }

  /**
   * Build the driver-seat getaway ambulance foreground frame + LIVE driver-side WING MIRROR
   * displaying the real 3D abandoned hospital vanishing into nocturnal storm darkness!
   */
  private buildEscapeCabinAndSideMirror(): void {
    this.cabinGroup.visible = false
    const frameMat = new THREE.MeshStandardMaterial({ color: '#14191b', roughness: 0.78, metalness: 0.3 })
    const rubberTrim = this.mats.matteRubberMat

    // Driver window pillar (A-pillar) & door sill
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 1.9), frameMat)
    sill.position.set(-0.78, 1.16, -0.35)
    this.cabinGroup.add(sill)

    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.14), frameMat)
    pillar.position.set(-0.78, 1.75, -0.95)
    pillar.rotation.x = 0.24
    this.cabinGroup.add(pillar)

    // Dashboard + dim emerald speedometer glow + steering wheel rim
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.32, 0.55), rubberTrim)
    dash.position.set(0.05, 1.24, -1.05)
    this.cabinGroup.add(dash)

    const gaugeGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.12),
      new THREE.MeshBasicMaterial({ color: '#5be6b4' }),
    )
    gaugeGlow.position.set(-0.18, 1.38, -0.77)
    this.cabinGroup.add(gaugeGlow)

    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.024, 10, 24), rubberTrim)
    wheel.position.set(-0.18, 1.44, -0.62)
    wheel.rotation.x = -0.38
    this.cabinGroup.add(wheel)

    // Driver-side Wing Mirror Arm + Housing (mounted prominently on the left side!)
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), frameMat)
    arm.rotation.z = Math.PI * 0.5
    arm.position.set(-0.96, 1.48, -0.82)
    this.cabinGroup.add(arm)

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.08), rubberTrim)
    housing.position.set(-1.14, 1.54, -0.82)
    housing.rotation.y = 0.28
    this.cabinGroup.add(housing)

    // LIVE 3D SIDE-MIRROR GLASS SURFACE displaying rear-facing RenderTarget!
    const mirrorMat = new THREE.MeshBasicMaterial({ map: this.mirrorTarget.texture })
    this.mirrorPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 0.29), mirrorMat)
    this.mirrorPlane.position.set(-1.13, 1.54, -0.776)
    this.mirrorPlane.rotation.y = 0.28
    // Flip horizontally like a real automotive side mirror!
    this.mirrorPlane.scale.x = -1
    this.cabinGroup.add(this.mirrorPlane)

    // Subtle cabin dome light
    const dome = new THREE.PointLight('#2b5248', 0.9, 3.2, 2)
    dome.position.set(-0.2, 1.95, -0.3)
    this.cabinGroup.add(dome)

    // Ambulance headlights cutting through rainy night road ahead (-Z)
    const hl = new THREE.SpotLight('#e2f0ff', 28, 45, Math.PI / 4, 0.45, 1.3)
    hl.position.set(0, 1.0, -1.6)
    const hlTarget = new THREE.Object3D()
    hlTarget.position.set(0, 0.4, -22)
    this.cabinGroup.add(hlTarget)
    hl.target = hlTarget
    this.cabinGroup.add(hl)

    this.scene.add(this.cabinGroup)
  }

  /** Trigger the brutal bisection capture & giant mutation horror cutscene! */
  startBisection(
    at: THREE.Vector3,
    stalker: Actor | null,
    subtitles: { title: string; sub1: string; sub2: string },
    onSubtitle: (sub: CinematicSubtitle | null) => void,
    onDone: () => void,
  ): void {
    this.active = 'bisect'
    this.elapsed = 0
    this.duration = 4.9
    this.bloodOverlay = 0.35
    this.targetStalker = stalker
    this.onSubtitle = onSubtitle
    this.onDone = onDone
    this.phaseTriggered.clear()

    this.bisectGroup.visible = true
    this.bisectGroup.position.set(at.x, 0, at.z)
    this.upperHalf.position.set(0, 0.96, 0)
    this.upperHalf.rotation.set(0, 0, 0)
    this.lowerHalf.position.set(0, 0, 0)
    this.lowerHalf.rotation.set(0, 0, 0)
    this.mutantShadow.visible = false
    this.mutantShadow.scale.set(0.55, 0.4, 0.55)

    this.audio.setSilenceDrop(false)
    this.audio.play('jumpscare', { volume: 1.0 })
    this.onSubtitle({ title: subtitles.title, line: subtitles.sub1 })
    this.subtitleCache = subtitles
  }

  private subtitleCache: { title: string; sub1: string; sub2: string; sub3?: string; sub4?: string; title2?: string } = {
    title: '',
    sub1: '',
    sub2: '',
  }

  /** Trigger the Perimeter Fence Vault -> Horrifying Melting Monster -> Ambulance Side-Mirror Ending! */
  startEscapeEnding(
    stalker: Actor | null,
    subtitles: { title: string; sub1: string; sub2: string; title2: string; sub3: string; sub4: string },
    onSubtitle: (sub: CinematicSubtitle | null) => void,
    onDone: () => void,
  ): void {
    this.active = 'escape_sequence'
    this.elapsed = 0
    this.duration = 10.6
    this.bloodOverlay = 0
    this.targetStalker = stalker
    this.onSubtitle = onSubtitle
    this.onDone = onDone
    this.phaseTriggered.clear()
    this.subtitleCache = subtitles

    // Position the giant enraged Stalker slamming into the inside of the perimeter fence (z = -23.4)
    if (stalker) {
      stalker.aiState = 'melting'
      stalker.root.position.set(0, 0, -23.3)
      stalker.yaw = Math.PI
      stalker.root.rotation.y = Math.PI
      stalker.visualPivot.position.set(0, 0, 0)
      stalker.visualPivot.scale.setScalar(CONFIG.stalker.climaxScale)
    }

    this.meltPool.visible = true
    this.meltPool.position.set(0, 0.04, -23.3)
    this.meltPool.scale.set(0.08, 1, 0.08)
    for (const b of this.meltBubbles) b.visible = false

    this.cabinGroup.visible = false
    this.cabinGroup.position.copy(this.vanStartPos)
    this.audio.setSilenceDrop(false)
    this.onSubtitle({ title: subtitles.title, line: subtitles.sub1 })
  }

  reset(): void {
    this.active = null
    this.elapsed = 0
    this.bloodOverlay = 0
    this.bisectGroup.visible = false
    this.meltPool.visible = false
    for (const b of this.meltBubbles) b.visible = false
    this.cabinGroup.visible = false
    this.onSubtitle?.(null)
  }

  /** Advance active cutscene and position camera; also renders live side-mirror texture during Phase B! */
  update(dt: number, cam: FirstPersonCamera, gl: THREE.WebGLRenderer): boolean {
    if (!this.active) return false
    this.elapsed += dt

    if (this.active === 'bisect') {
      const t = this.elapsed
      const origin = this.bisectGroup.position

      // 0..0.7s: monster lunges violently at victim
      if (t < 0.75) {
        this.bloodOverlay = 0.25 + (t / 0.75) * 0.65
        const camPos = origin.clone().add(new THREE.Vector3(0.4, 1.55, 2.35 - t * 1.1))
        const look = origin.clone().add(new THREE.Vector3(0, 1.35, 0))
        cam.setCinematic(camPos, look, -8 + t * 14, Math.sin(t * 42) * 0.08)
      } else if (t < 2.55) {
        // 0.75..2.55s: BRUTAL BISECTION SPLIT! Upper torso rips cleanly apart from lower legs + arterial spray!
        if (!this.phaseTriggered.has('split')) {
          this.phaseTriggered.add('split')
          this.audio.play('bisect_gore', { volume: 1.0 })
          this.fx.burstBlood(origin.clone().add(new THREE.Vector3(0, 1.0, 0)), 95)
          cam.addShake(1.2)
        }
        const p = Math.min(1, (t - 0.75) / 1.15)
        this.bloodOverlay = Math.max(0.35, 1.0 - p * 0.55)
        // Upper body violently cleaves sideways & slams to wet tiles
        this.upperHalf.position.set(p * 0.85, Math.max(0.18, 0.96 - p * p * 0.82), p * 0.35)
        this.upperHalf.rotation.set(p * 1.25, p * 0.4, -p * 1.48)
        // Lower legs buckle backward
        this.lowerHalf.position.set(-p * 0.32, Math.max(0, -p * 0.14), -p * 0.28)
        this.lowerHalf.rotation.set(-p * 1.42, 0, p * 0.32)

        const camPos = origin.clone().add(new THREE.Vector3(1.15, 1.25 - p * 0.35, 2.15))
        cam.setCinematic(camPos, origin.clone().add(new THREE.Vector3(0.2, 0.65, 0)), 4, -0.14 * p)
      } else {
        // 2.55..4.9s: GIANT GROTESQUE MUTATION! Caught victim rises taller & monstrous!
        if (!this.phaseTriggered.has('mutate')) {
          this.phaseTriggered.add('mutate')
          this.mutantShadow.visible = true
          this.audio.play('monster_breath', { volume: 1.0, rate: 0.72 })
          this.fx.burstBlood(origin.clone().add(new THREE.Vector3(0, 1.2, 0)), 50)
          this.onSubtitle?.({ title: this.subtitleCache.title, line: this.subtitleCache.sub2 })
        }
        const p = Math.min(1, (t - 2.55) / 1.9)
        const ease = 1 - Math.pow(1 - p, 3)
        this.bloodOverlay = 0.35 + Math.sin(t * 9) * 0.12
        const s = 0.55 + ease * 0.85
        this.mutantShadow.scale.set(s * (1 + Math.sin(t * 16) * 0.04), s * 1.06, s)
        this.mutantShadow.position.y = -0.35 * (1 - ease)
        const camPos = origin.clone().add(new THREE.Vector3(Math.sin(p * 0.6) * 0.9, 1.05 + ease * 0.4, 2.95))
        cam.setCinematic(camPos, origin.clone().add(new THREE.Vector3(0, 1.35 + ease * 0.65, 0)), -4, Math.sin(t * 14) * 0.03)
      }

      if (t >= this.duration) {
        this.finish()
      }
      return true
    }

    if (this.active === 'escape_sequence') {
      const t = this.elapsed

      if (t < 4.5) {
        // PHASE A: Vault over perimeter barbed fence -> Giant Stalker HORRIFICALLY MELTS DOWN!
        if (t < 0.95) {
          const p = t / 0.95
          const arcY = 1.65 + Math.sin(p * Math.PI) * 2.15
          const z = THREE.MathUtils.lerp(-23.2, -26.8, p)
          cam.setCinematic(new THREE.Vector3(0.35, arcY, z), new THREE.Vector3(0, 1.8, -23.3), 8, Math.sin(p * Math.PI) * 0.15)
        } else {
          if (!this.phaseTriggered.has('melt')) {
            this.phaseTriggered.add('melt')
            this.audio.play('monster_melt', { volume: 1.0 })
            this.audio.setMusicDynamics(0.65, 1.15)
            this.onSubtitle?.({ title: this.subtitleCache.title, line: this.subtitleCache.sub2 })
          }
          const mp = Math.min(1, (t - 0.95) / 3.2)
          const base = CONFIG.stalker.climaxScale
          if (this.targetStalker) {
            // Monster visibly squashes down, ripples, and melts into the expanding boiling sludge pool!
            const squashY = Math.max(0.03, base * Math.pow(1 - mp, 1.65))
            const spreadXZ = base * (1 + mp * 0.85) + Math.sin(t * 22) * 0.06 * (1 - mp)
            this.targetStalker.visualPivot.scale.set(spreadXZ, squashY, spreadXZ)
            this.targetStalker.visualPivot.rotation.z = Math.sin(t * 14) * 0.12 * (1 - mp)
          }
          // Expanding acidic puddle + boiling bubbles + acid steam particles!
          const poolR = 0.25 + mp * 1.65
          this.meltPool.scale.set(poolR, 1, poolR)
          for (let i = 0; i < this.meltBubbles.length; i += 1) {
            const b = this.meltBubbles[i]
            b.visible = mp > 0.08
            const ang = i * 1.7 + t * 0.4
            const rad = (0.35 + (i % 4) * 0.36) * Math.min(1.3, mp * 1.4)
            const pop = Math.abs(Math.sin(t * (4 + (i % 3) * 1.8) + i))
            b.position.set(Math.cos(ang) * rad, 0.05 + pop * 0.22, -23.3 + Math.sin(ang) * rad)
            b.scale.setScalar(0.5 + pop * 0.85)
          }
          if (Math.random() < 0.65) {
            this.fx.emitAcidSteam(new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.2, -23.3 + (Math.random() - 0.5) * 2.2))
          }

          const camPos = new THREE.Vector3(Math.sin(mp * 0.5) * 1.2, 1.65 - mp * 0.32, -27.2 - mp * 0.6)
          cam.setCinematic(camPos, new THREE.Vector3(0, Math.max(0.25, 1.6 - mp * 1.35), -23.3), -4, 0)
        }
      } else {
        // PHASE B (4.5..10.6s): GETAWAY AMBULANCE & LIVE SIDE-MIRROR DISAPPEARING HOSPITAL!!
        if (!this.phaseTriggered.has('car')) {
          this.phaseTriggered.add('car')
          this.cabinGroup.visible = true
          this.audio.play('car_escape', { volume: 1.0 })
          this.audio.setMusicDynamics(0.35, 0.96)
          this.onSubtitle?.({ title: this.subtitleCache.title2 ?? this.subtitleCache.title, line: this.subtitleCache.sub3 ?? '' })
        }
        const ct = t - 4.5
        if (ct > 2.4 && !this.phaseTriggered.has('mirror_line')) {
          this.phaseTriggered.add('mirror_line')
          this.onSubtitle?.({ title: this.subtitleCache.title2 ?? this.subtitleCache.title, line: this.subtitleCache.sub4 ?? '' })
        }

        // Ambulance accelerates rapidly away along -Z so the abandoned hospital recedes far behind!
        const accel = ct * ct * 3.8 + ct * 2.2
        this.cabinGroup.position.set(0, 0, this.vanStartPos.z - accel)
        const engineVib = Math.sin(t * 48) * 0.008 + Math.sin(t * 21) * 0.005

        // Render LIVE rear-facing camera from the driver-side mirror looking back at the haunted hospital!
        this.mirrorCamera.position.set(
          this.cabinGroup.position.x - 1.25,
          1.56,
          this.cabinGroup.position.z - 0.72,
        )
        this.mirrorCamera.lookAt(this.mirrorHospitalAnchor)
        this.cabinGroup.visible = false
        const prevTarget = gl.getRenderTarget()
        gl.setRenderTarget(this.mirrorTarget)
        gl.render(this.scene, this.mirrorCamera)
        gl.setRenderTarget(prevTarget)
        this.cabinGroup.visible = true

        // Main driver camera smoothly pans from windshield left onto a dramatic close-up of the SIDE MIRROR!
        const pan = Math.min(1, Math.max(0, (ct - 0.9) / 2.6))
        const easePan = pan * pan * (3 - 2 * pan)
        const camPos = new THREE.Vector3(
          this.cabinGroup.position.x - 0.24 - easePan * 0.24,
          1.62 + engineVib,
          this.cabinGroup.position.z - 0.14 - easePan * 0.08,
        )
        const lookWindshield = new THREE.Vector3(this.cabinGroup.position.x - 0.3, 1.48, this.cabinGroup.position.z - 12)
        const lookMirror = new THREE.Vector3(this.cabinGroup.position.x - 1.14, 1.54, this.cabinGroup.position.z - 0.8)
        const lookAt = lookWindshield.lerp(lookMirror, easePan)
        cam.setCinematic(camPos, lookAt, -14 * easePan, engineVib * 0.7)
      }

      if (t >= this.duration) {
        this.finish()
      }
      return true
    }

    return false
  }

  private finish(): void {
    const done = this.onDone
    this.active = null
    this.onSubtitle?.(null)
    this.onDone = undefined
    done?.()
  }

  dispose(): void {
    this.mirrorTarget.dispose()
  }
}
