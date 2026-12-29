import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Audio } from '../engine/audio'
import type { Input } from '../engine/input'
import { Physics } from '../engine/physics'
import type { Renderer } from '../engine/renderer'
import type { PlayerRole, Quality } from '../engine/save'
import type { AdminDebugState } from '../admin-bridge'
import { Actor, type ActorClips } from './actors'
import { FirstPersonCamera } from './camera'
import { CinematicDirector, type CinematicSubtitle } from './cinematics'
import { CONFIG } from './config'
import { HorrorFx } from './fx'
import { MicSensor } from './mic'
import { Player } from './player'
import {
  activateGenerator,
  catchPlayer,
  completeEscape,
  createRun,
  recordInfection,
  tickRun,
  triggerVisionPeek,
  type RunState,
} from './rules'
import { tuning } from './tuning'
import { HOSPITAL_WAYPOINTS, HospitalWorld, isWalkable, type PropModelSet } from './world'
import type { RemotePlayer } from '../multiplayer'

export type Mode = 'attract' | 'playing' | 'paused' | 'ended'
export type Hint = 'move' | 'look' | 'flashlight' | 'escape'
export type Compass = { angle: number; distance: number; rise: number }

export type InteractPrompt = {
  key: string
  kind: 'generator' | 'locker' | 'door' | 'unhide' | 'battery' | 'vision' | 'fence' | 'capture'
}

export type ChatEvent = {
  sender: string
  text: string
  system?: boolean
  danger?: boolean
}

export type GameHooks = {
  popup(text: string, screen: { x: number; y: number }, kind: 'score' | 'hurt'): void
  hurt(): void
  jumpscare(whisperKey: string): void
  banner(key: string, vars?: Record<string, string | number>): void
  chat(msg: ChatEvent): void
  prompt(prompt: InteractPrompt | null): void
  subtitle(sub: CinematicSubtitle | null): void
  hint(hint: Hint | null): void
  tutorialDone(): void
  end(run: RunState): void
}

export type CharacterModelBundle = {
  stalker?: GLTF
  survivor?: GLTF
}

const BOT_NAMES = ['서지민', '김도현', '박수아', '이민준']
const BOT_CHAT_LINES = [
  '저기 북쪽 복도 끝에서 젖은 발소리가 들렸어...',
  '손전등 배터리 아껴 써! 깜빡이기 시작하면 끝이야.',
  '간호사실에 불 켜져 있어, 잠시 숨 고르기 좋을 듯.',
  '시야 투시 단말기 쓰면 괴물이 위치를 역추적한다니까 조심해!',
  '비상 발전기 3대만 다 켜면 외곽 철조망 전력이 끊긴대!',
  '벽 너머에서 거친 숨소리 들리지 않아...? 숨 참아!',
]

function extractClips(gltf: GLTF): ActorClips {
  const anims = gltf.animations ?? []
  const byName = (kw: string) => anims.find(a => a.name.toLowerCase().includes(kw))
  return {
    idle: byName('idle') ?? byName('stand') ?? anims[0],
    walk: byName('walk') ?? anims[1] ?? anims[0],
    run: byName('run') ?? byName('sprint') ?? anims[2] ?? anims[1] ?? anims[0],
  }
}

/**
 * Ward Zero: Silence — 3D Psychological Horror, Infection Tag & Escape Survival Orchestrator.
 * Owns the abandoned Korean psychiatric hospital, Rapier physics, volumetric flashlight player,
 * AI Stalker + AI Survivor bots (who mutate into larger grotesque taggers when caught),
 * real microphone noise sensor, psychological dread pacing, jumpscare director, and 3D cutscenes.
 */
export class Game {
  mode: Mode = 'attract'
  run: RunState
  reducedMotion = false
  readonly mic = new MicSensor()
  adminState: AdminDebugState = { roomBypass: false, fly: false, noclip: false, reveal: false, outOfBounds: false }

  private readonly physics: Physics
  private readonly world: HospitalWorld
  private readonly player: Player
  private readonly cam = new FirstPersonCamera()
  private readonly fx = new HorrorFx()
  private readonly cinematics: CinematicDirector

  private stalker!: Actor
  private bots: Actor[] = []
  private charModels: CharacterModelBundle = {}
  private stalkerClips: ActorClips = {}
  private survivorClips: ActorClips = {}
  private remoteActors = new Map<string, Actor>()
  private remoteTargets = new Map<string, { x: number; y: number; z: number; yaw: number }>()

  private simTime = 0
  private time = 0
  private fearLevel = 0
  private jumpscareTimer = 18
  private shadowTeaseDone = false
  private nursesVisited = false
  private nursesBetrayTimer = 0
  private botChatTimer = 7
  private botChatIdx = 0
  private visionTargetActor: Actor | null = null
  private currentPrompt: InteractPrompt | null = null
  private nearestInteract: { kind: InteractPrompt['kind']; id?: string; actor?: Actor } | null = null
  private micAlertCooldown = 0
  private batteryWarned = false
  private doorLingerNotified = false

  private tutorial: Hint | null = null
  private tutorialLook = 0
  private tutorialStart = new THREE.Vector3()
  private activeBotCount = CONFIG.run.botCount

  constructor(
    private readonly renderer: Renderer,
    private readonly input: Input,
    private readonly audio: Audio,
    private readonly hooks: GameHooks,
  ) {
    this.physics = new Physics(CONFIG.player.gravity)
    this.world = new HospitalWorld(this.physics, renderer.gl, renderer.shadowMapSize, true)
    this.player = new Player(this.physics, this.world.scene, this.world.spawn)
    this.world.scene.add(this.player.root, this.fx.group)
    this.cinematics = new CinematicDirector(this.world.scene, this.world.mats, this.fx, this.audio)

    this.run = createRun('survivor', this.activeBotCount)
    this.spawnActors('survivor', this.activeBotCount)
    this.cam.reset(this.world.spawn, 0)
  }

  get camera(): THREE.PerspectiveCamera {
    return this.cam.camera
  }

  /** Attach Highest-Quality rigged character GLBs whenever streamed from CDN. */
  attachCharacterModels(bundle: CharacterModelBundle): void {
    if (bundle.stalker) {
      this.charModels.stalker = bundle.stalker
      this.stalkerClips = extractClips(bundle.stalker)
    }
    if (bundle.survivor) {
      this.charModels.survivor = bundle.survivor
      this.survivorClips = extractClips(bundle.survivor)
    }
    this.applyLoadedActorModels()
  }

  /** Attach Highest-Quality hospital prop GLBs whenever streamed from CDN. */
  attachPropModels(props: PropModelSet): void {
    this.world.attachPropModels(props)
  }

  upsertRemotePlayer(player: RemotePlayer): void {
    if (!player?.id) return
    let actor = this.remoteActors.get(player.id)
    if (!actor) {
      actor = new Actor(`remote-${player.id}`, player.name || '생존자', 'survivor', new THREE.Vector3(player.x, player.y, player.z), this.world.mats)
      this.remoteActors.set(player.id, actor)
      this.world.scene.add(actor.root)
      if (this.charModels.survivor) actor.attachRiggedGltf(this.charModels.survivor, this.survivorClips)
    }
    this.remoteTargets.set(player.id, { x: player.x, y: player.y, z: player.z, yaw: player.yaw })
  }

  removeRemotePlayer(id: string): void {
    const actor = this.remoteActors.get(id)
    if (actor) this.world.scene.remove(actor.root)
    this.remoteActors.delete(id)
    this.remoteTargets.delete(id)
  }

  localPose(): { x: number; y: number; z: number; yaw: number } {
    return { x: this.player.root.position.x, y: this.player.root.position.y, z: this.player.root.position.z, yaw: this.cam.yaw }
  }

  private applyLoadedActorModels(): void {
    if (this.stalker && this.charModels.stalker) {
      this.stalker.attachRiggedGltf(this.charModels.stalker, this.stalkerClips, false)
    }
    for (const bot of this.bots) {
      if (bot.role === 'survivor' && this.charModels.survivor) {
        bot.attachRiggedGltf(this.charModels.survivor, this.survivorClips, false)
      } else if (bot.role !== 'survivor' && this.charModels.stalker) {
        bot.attachRiggedGltf(this.charModels.stalker, this.stalkerClips, true)
      }
    }
    for (const actor of this.remoteActors.values()) {
      if (this.charModels.survivor) actor.attachRiggedGltf(this.charModels.survivor, this.survivorClips, false)
    }
  }

  private clearActors(): void {
    if (this.stalker) this.world.scene.remove(this.stalker.root)
    for (const b of this.bots) this.world.scene.remove(b.root)
    this.bots = []
  }

  private spawnActors(role: PlayerRole, botCount: number): void {
    this.clearActors()
    this.activeBotCount = Math.max(1, Math.min(4, botCount))

    // Primary Hospital Stalker starts deep in the East Morgue/Operating wing — NEVER visible at spawn!
    this.stalker = new Actor('stalker-0', '제0병동 괴물', 'stalker', new THREE.Vector3(11.2, 0, -10.5), this.world.mats)
    this.stalker.aiState = role === 'survivor' ? 'shadow_tease' : 'patrol'
    this.stalker.stateTimer = 14.0
    this.stalker.waypointIndex = 7
    this.world.scene.add(this.stalker.root)

    // AI Survivor Bots distributed through adjacent rooms & corridors
    const botSpawns = [
      new THREE.Vector3(-9.5, 0, -1.6), // Nurses' station
      new THREE.Vector3(-10.2, 0, -9.8), // West ward
      new THREE.Vector3(9.8, 0, 2.0), // East treatment
      new THREE.Vector3(-9.8, 0, 11.0), // SW waiting
    ]
    for (let i = 0; i < this.activeBotCount; i += 1) {
      const bot = new Actor(`bot-${i}`, BOT_NAMES[i % BOT_NAMES.length], 'survivor', botSpawns[i % botSpawns.length], this.world.mats)
      bot.waypointIndex = (i * 3 + 2) % HOSPITAL_WAYPOINTS.length
      this.world.scene.add(bot.root)
      this.bots.push(bot)
    }

    // In Tagger mode, the player IS the original Stalker, so the AI stalker acts as an ally shadow stalker or stays tucked away until an infection happens.
    if (role === 'tagger') {
      this.stalker.root.visible = false
    }

    this.applyLoadedActorModels()
  }

  /** Begin or restart a horror survival / infection tag match. */
  start(tutorial: boolean, opts: { role?: PlayerRole; botCount?: number; roomName?: string } = {}): void {
    tuning.activate('run')
    const role = opts.role ?? this.run.role ?? 'survivor'
    const botCount = opts.botCount ?? this.activeBotCount
    this.cinematics.reset()
    this.fx.clear()
    this.world.resetNursesStation()
    this.world.setFenceUnlocked(false)
    for (const g of this.world.generators) this.world.setGeneratorLit(g, false)
    for (const p of this.world.pickups) p.taken = false
    for (const hs of this.world.hidingSpots) {
      hs.handleTurnPhase = 0
      if (hs.doorPivot) hs.doorPivot.rotation.y = -1.25
    }

    this.player.hidingSpot = null
    this.player.teleport(this.world.spawn)
    this.cam.reset(this.world.spawn, 0) // Faces straight down the main flooded hospital corridor (-Z)!
    this.spawnActors(role, botCount)

    this.run = createRun(role, botCount, tuning.unranked)
    if (role === 'tagger') {
      // Tagger hunts the AI bots; player is already the original tagger.
      this.run.survivorsTotal = botCount
      this.run.survivorsAlive = botCount
      this.run.infectedCount = 1
      this.run.visionCharges = 3
    }

    this.mode = 'playing'
    this.fearLevel = 0
    this.jumpscareTimer = 19 + Math.random() * 10
    this.shadowTeaseDone = false
    this.nursesVisited = false
    this.nursesBetrayTimer = 0
    this.botChatTimer = 5
    this.botChatIdx = 0
    this.visionTargetActor = null
    this.batteryWarned = false
    this.doorLingerNotified = false
    this.micAlertCooldown = 0
    this.audio.setSilenceDrop(false)
    this.audio.setMusicDynamics(0.22, 1.0)

    this.input.endFrame()
    this.input.takeLook()

    this.tutorial = tutorial ? 'move' : null
    this.tutorialLook = 0
    this.tutorialStart.copy(this.world.spawn)
    this.hooks.hint(this.tutorial)
    this.hooks.prompt(null)
    this.hooks.subtitle(null)

    const roomLabel = opts.roomName?.trim() || '제0병동 야간 수색조'
    this.hooks.chat({
      sender: '시스템',
      text: `[${roomLabel}] 접속 완료 — ${role === 'tagger' ? '원조 술래로 모든 생존자를 감염시키세요.' : '비상 발전기 3대를 가동하고 외곽 펜스를 넘어 탈출하세요.'}`,
      system: true,
    })
  }

  pause(): void {
    if (this.mode === 'playing') {
      this.mode = 'paused'
      this.audio.setSilenceDrop(false)
    }
  }

  resume(): void {
    if (this.mode !== 'paused') return
    this.mode = 'playing'
    this.input.endFrame()
    this.input.takeLook()
  }

  toTitle(): void {
    this.mode = 'attract'
    this.cinematics.reset()
    this.audio.setSilenceDrop(false)
    this.audio.setMusicDynamics(0.25, 1.0)
    this.hooks.hint(null)
    this.hooks.prompt(null)
    this.hooks.subtitle(null)
  }

  setQuality(quality: Quality): void {
    this.renderer.applyQuality(quality)
    this.world.scene.traverse(obj => {
      const material = (obj as THREE.Mesh).material
      for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true
    })
  }

  applyAdminState(state: AdminDebugState): void {
    this.adminState = { ...state }
    if (Object.values(state).some(Boolean)) {
      this.run.unranked = true
      this.hooks.banner('관리자 테스트 권한 활성화 — 이번 런은 비랭킹입니다.')
    }
    if (state.reveal) this.hooks.chat({ sender: '관리자 테스트', text: '답·목표 공개: HUD 나침반과 테스트 목적지를 확인할 수 있습니다.', system: true, danger: true })
  }

  step(dt: number): void {
    this.simTime += dt
    const interactPressed = this.input.consume('interact')
    const flashPressed = this.input.consume('flashlight')
    const visionPressed = this.input.consume('vision')
    const attackPressed = this.input.consume('attack')

    const playing = this.mode === 'playing' && !this.cinematics.active
    if (!playing) {
      this.physics.step(dt)
      return
    }

    this.run.unranked ||= tuning.unranked

    // 1. Toggle flashlight (F / Right-click)
    if (flashPressed) {
      if (this.run.battery > 0.2 || this.run.role === 'tagger') {
        this.run.flashlightOn = !this.run.flashlightOn
        this.audio.play('flashlight', { volume: 0.85 })
        if (this.tutorial === 'flashlight') {
          this.advanceTutorial('escape')
          this.hooks.tutorialDone()
        }
      } else {
        this.hooks.banner('event.noBattery')
      }
    }

    // 2. Participant Vision-Peeking Item (Q): Peek through another participant's live 3D eyes!
    // Per user spec: peeking reveals their position, AND the monster detects & tracks the location signal!
    if (visionPressed) {
      const target = this.pickVisionTarget()
      if (target) {
        const res = triggerVisionPeek(this.run, target.name, 5.5)
        if (res.activated) {
          this.run = res.state
          this.visionTargetActor = target
          this.audio.play('ui', { volume: 0.9, rate: 0.72 })
          this.hooks.banner('event.visionPeek', { name: target.name })
          this.hooks.chat({
            sender: '시스템',
            text: `${target.name}의 시야에 동기화되었습니다. 괴물이 위치 신호를 추적하기 시작합니다!`,
            system: true,
            danger: true,
          })
          // Monster locks onto the vision-peek location ping!
          if (this.run.role === 'survivor' && this.stalker.aiState !== 'climax_rage') {
            this.stalker.aiState = 'investigate'
            this.stalker.targetPos.copy(this.player.root.position)
            this.stalker.stateTimer = 8.5
          }
          if (this.tutorial === 'flashlight') {
            this.advanceTutorial('escape')
            this.hooks.tutorialDone()
          }
        }
      }
    }
    if (this.run.visionTimer <= 0) this.visionTargetActor = null

    // 3. Stamina & Breath-Hold mechanics
    const holdingBreath = this.input.held('breath') && this.run.breath > 2
    this.run.holdingBreath = holdingBreath
    if (holdingBreath) {
      this.run.breath = Math.max(0, this.run.breath - CONFIG.player.breathDrain * dt)
    } else {
      this.run.breath = Math.min(CONFIG.player.breathMax, this.run.breath + CONFIG.player.breathRecover * dt)
    }

    const canSprint = this.run.stamina > 8 && !holdingBreath
    const moveRes = this.adminState.fly || this.adminState.noclip
      ? (this.run.unranked = true, this.player.adminStep(dt, this.input.move.x, this.input.move.y, this.cam.yaw, this.adminState.fly), { stepped: false, sprinting: false })
      : this.player.step(
          dt,
          {
            moveX: this.input.move.x,
            moveY: this.input.move.y,
            sprint: this.input.held('sprint'),
            crouch: holdingBreath,
          },
          this.cam.yaw,
          { maxSpeed: CONFIG.player.walkSpeed, canSprint, isTagger: this.run.role === 'tagger' },
        )
    if (moveRes.sprinting) {
      this.run.stamina = Math.max(0, this.run.stamina - CONFIG.player.staminaDrain * dt)
    } else {
      this.run.stamina = Math.min(CONFIG.player.staminaMax, this.run.stamina + CONFIG.player.staminaRecover * dt)
    }
    if (moveRes.stepped) {
      this.audio.play('footsteps_wet', {
        volume: moveRes.sprinting ? 0.62 : 0.34,
        rate: moveRes.sprinting ? 1.18 : 0.92 + Math.random() * 0.14,
      })
    }

    this.physics.step(dt)
    const playerPos = this.player.root.position

    // 4. Real Microphone + Footstep Acoustic Noise Sensor
    const noise = this.mic.sample(this.player.horizontalSpeed, moveRes.sprinting, holdingBreath, this.run.silenceActive)
    this.run.noiseLevel = noise
    this.run.hiding = Boolean(this.player.hidingSpot)
    if (this.micAlertCooldown > 0) this.micAlertCooldown -= dt
    if (this.mic.loud && this.run.role === 'survivor') {
      if (this.mic.enabled && this.micAlertCooldown <= 0) {
        this.micAlertCooldown = 9
        this.hooks.banner('event.micAlert')
      }
      if (this.stalker.aiState !== 'shadow_tease' && this.stalker.aiState !== 'climax_rage') {
        const dist = this.stalker.root.position.distanceTo(playerPos)
        if (dist < CONFIG.stalker.hearingRange + 7) {
          this.stalker.aiState = 'investigate'
          this.stalker.targetPos.copy(playerPos)
          this.stalker.stateTimer = 7.5
        }
      }
    }

    // 5. Context Interactions (Generators, Hiding Lockers/Doors, Pickups, Escape Fence, Tagger Capture)
    this.scanNearestInteract(playerPos)
    if (interactPressed || (this.run.role === 'tagger' && attackPressed)) {
      this.executeInteraction(playerPos)
    }

    // 6. Psychological Horror Director (Shadow Tease, Nurses' Station Betrayal, Silence Drop, Jumpscares)
    this.updateHorrorDirector(dt, playerPos)

    // 7. Update AI Stalker + AI Survivor/Mutated Bots
    this.updateStalkerAI(dt, playerPos)
    this.updateBotsAI(dt, playerPos)

    // 8. Tick run rules, battery warning & tutorial
    this.run = tickRun(this.run, dt)
    if (!this.batteryWarned && this.run.battery < 22 && this.run.role === 'survivor') {
      this.batteryWarned = true
      this.hooks.banner('event.noBattery')
    }
    this.updateTutorial(playerPos)

    if (this.run.phase !== 'playing' && !this.cinematics.active) {
      this.finishRun()
    }
  }

  private pickVisionTarget(): Actor | null {
    if (this.run.role === 'tagger') {
      const alive = this.bots.filter(b => b.role === 'survivor')
      return alive[Math.floor(Math.random() * alive.length)] ?? null
    }
    // Survivor peeks through the Stalker's terrifying eyes half the time, or a living AI survivor!
    const aliveBots = this.bots.filter(b => b.role === 'survivor')
    if (aliveBots.length > 0 && Math.random() < 0.55) {
      return aliveBots[Math.floor(Math.random() * aliveBots.length)]
    }
    return this.stalker
  }

  private scanNearestInteract(pos: THREE.Vector3): void {
    type Candidate = { kind: InteractPrompt['kind']; id?: string; actor?: Actor; d: number }
    let best: Candidate | null = null
    const consider = (kind: InteractPrompt['kind'], d: number, id?: string, actor?: Actor) => {
      if (!best || d < best.d) best = { kind, id, actor, d }
    }

    if (this.player.hidingSpot) {
      consider('unhide', 0.1, this.player.hidingSpot.id)
    } else if (this.run.role === 'tagger') {
      for (const b of this.bots) {
        if (b.role !== 'survivor') continue
        const d = b.root.position.distanceTo(pos)
        if (d < 2.3) consider('capture', d, b.id, b)
      }
    } else {
      // Check perimeter fence vault once Escape Climax is unlocked!
      if (this.run.escapeStage === 'climax' && pos.distanceTo(this.world.fencePos) < 3.4) {
        consider('fence', pos.distanceTo(this.world.fencePos))
      }
      for (const g of this.world.generators) {
        if (g.lit) continue
        const d = g.pos.distanceTo(pos)
        if (d < 2.6) consider('generator', d, g.id)
      }
      for (const p of this.world.pickups) {
        if (p.taken) continue
        const d = p.pos.distanceTo(pos)
        if (d < 2.1) consider(p.kind === 'battery' ? 'battery' : 'vision', d, p.id)
      }
      for (const hs of this.world.hidingSpots) {
        const d = hs.interactPos.distanceTo(pos)
        if (d < 2.2) consider(hs.kind === 'door' ? 'door' : 'locker', d, hs.id)
      }
    }

    this.nearestInteract = best
    const found = best as Candidate | null
    const nextPrompt: InteractPrompt | null = found
      ? { kind: found.kind, key: `prompt.interact.${found.kind}` }
      : null
    if (nextPrompt?.key !== this.currentPrompt?.key) {
      this.currentPrompt = nextPrompt
      this.hooks.prompt(nextPrompt)
    }
  }

  private executeInteraction(pos: THREE.Vector3): void {
    const it = this.nearestInteract
    if (!it) return

    if (it.kind === 'unhide') {
      this.player.exitHide()
      this.audio.play('door_handle', { volume: 0.7, rate: 1.1 })
      this.doorLingerNotified = false
      return
    }

    if (it.kind === 'door' || it.kind === 'locker') {
      const hs = this.world.hidingSpots.find(h => h.id === it.id)
      if (hs) {
        this.player.enterHide(hs)
        this.cam.yaw = hs.peekYaw
        this.audio.play('door_handle', { volume: 0.85, rate: 0.9 })
      }
      return
    }

    if (it.kind === 'battery' || it.kind === 'vision') {
      const p = this.world.pickups.find(x => x.id === it.id)
      if (p && !p.taken) {
        p.taken = true
        this.audio.play('ui', { volume: 0.8, rate: 1.15 })
        if (p.kind === 'battery') {
          this.run.battery = Math.min(CONFIG.player.batteryMax, this.run.battery + 45)
          this.batteryWarned = false
          this.hooks.banner('event.batteryPicked')
        } else {
          this.run.visionCharges += 1
          this.hooks.banner('event.visionPicked')
        }
      }
      return
    }

    if (it.kind === 'generator') {
      const g = this.world.generators.find(x => x.id === it.id)
      if (g && !g.lit) {
        this.world.setGeneratorLit(g, true)
        const res = activateGenerator(this.run)
        this.run = res.state
        this.audio.play('generator', { volume: 0.95 })
        this.fx.burstSparks(g.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), 42)
        this.hooks.popup(`+${res.points}`, this.project(g.pos.clone().add(new THREE.Vector3(0, 1.8, 0))), 'score')

        if (res.triggeredClimax) {
          this.enterEscapeClimax()
        } else {
          this.hooks.banner('event.generatorOn', { cur: this.run.generatorsLit, total: this.run.generatorsTotal })
          this.hooks.chat({
            sender: '시스템',
            text: `비상 발전기 가동 완료 (${this.run.generatorsLit}/${this.run.generatorsTotal}) — 소음을 감지한 괴물이 몰려옵니다!`,
            system: true,
            danger: true,
          })
          // Noise draws the Stalker right to the newly started generator!
          this.stalker.aiState = 'investigate'
          this.stalker.targetPos.copy(g.pos)
          this.stalker.stateTimer = 11
        }
      }
      return
    }

    if (it.kind === 'fence' && this.run.escapeStage === 'climax') {
      this.startEscapeSequence()
      return
    }

    if (it.kind === 'capture' && it.actor && this.run.role === 'tagger') {
      this.infectSurvivorBot(it.actor, pos)
    }
  }

  /**
   * ESCAPE CLIMAX: Monster becomes noticeably larger, more grotesque, glowing crimson rage,
   * slightly faster, and chase music accelerates dramatically!
   */
  private enterEscapeClimax(): void {
    this.world.setFenceUnlocked(true)
    this.stalker.enterClimaxRage()
    for (const b of this.bots) {
      if (b.role === 'infected') b.enterClimaxRage()
    }
    this.audio.setSilenceDrop(false)
    this.audio.setMusicDynamics(1.0, 1.54)
    this.audio.play('jumpscare', { volume: 0.95, rate: 0.85 })
    this.cam.addShake(0.95)
    this.hooks.banner('event.escapeClimax')
    this.hooks.chat({
      sender: '시스템',
      text: '외곽 철조망 펜스 봉쇄 해제! 괴물이 더욱 거대하고 기괴하게 폭주하며 쫓아옵니다 — 북쪽 마당으로 도주하세요!',
      system: true,
      danger: true,
    })
  }

  /** Player climbs over the perimeter fence -> Monster Melts -> Getaway Ambulance Live Side-Mirror Ending! */
  startEscapeSequence(): void {
    if (this.cinematics.active) return
    this.run = completeEscape(this.run)
    this.run.phase = 'cinematic'
    this.hooks.prompt(null)
    this.hooks.hint(null)
    this.cinematics.startEscapeEnding(
      this.stalker,
      {
        title: '외곽 펜스 돌파',
        sub1: '철조망 너머 빗속으로 뛰어내린 순간, 괴물의 피부가 끔찍하게 녹아내립니다...',
        sub2: '검붉은 점액으로 무너져 내리는 괴물을 뒤로하고 비상 구급차에 올라탑니다.',
        title2: '제0병동 탈출 성공',
        sub3: '엔진이 포효하며 젖은 아스팔트를 박차고 어둠 속으로 질주합니다.',
        sub4: '차량 사이드 미러 너머로 갇혀 있던 폐병원이 칠흑 같은 어둠 속으로 서서히 사라집니다...',
      },
      sub => this.hooks.subtitle(sub),
      () => {
        this.run.phase = 'won'
        this.finishRun()
      },
    )
  }

  /** Caught player survivor triggers the brutal Bisection & Giant Mutation Cutscene! */
  startPlayerBisection(at: THREE.Vector3): void {
    if (this.cinematics.active) return
    this.player.exitHide()
    this.run = catchPlayer(this.run)
    this.run.phase = 'cinematic'
    this.hooks.prompt(null)
    this.hooks.hint(null)
    this.hooks.hurt()
    this.cinematics.startBisection(
      at,
      this.stalker,
      {
        title: '감염 포획 — 신체 절단',
        sub1: '어둠 속에서 찢어지는 비명과 함께 몸이 두 동강 납니다...',
        sub2: '붉은 혈흔 속에서 뼈가 뒤틀리며 더 거대하고 기괴한 술래로 변이합니다.',
      },
      sub => this.hooks.subtitle(sub),
      () => {
        this.run.phase = 'lost'
        this.finishRun()
      },
    )
  }

  /** Caught AI survivor splits in arterial spray & mutates into a larger grotesque infected tagger! */
  private infectSurvivorBot(bot: Actor, capturePos: THREE.Vector3): void {
    bot.mutateIntoTagger(this.charModels.stalker, this.stalkerClips)
    this.fx.burstBlood(bot.root.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 80)
    this.audio.play('bisect_gore', { volume: 0.92 })
    this.cam.addShake(0.65)
    const res = recordInfection(this.run)
    this.run = res.state
    if (res.points > 0) {
      this.hooks.popup(`+${res.points}`, this.project(capturePos.clone().add(new THREE.Vector3(0, 1.5, 0))), 'score')
    }
    this.hooks.banner('event.participantInfected', { name: bot.name })
    this.hooks.chat({
      sender: '시스템',
      text: `${bot.name}님이 잔혹하게 포획되어 거대한 기괴 술래로 변이했습니다!`,
      system: true,
      danger: true,
    })

    // In Tagger mode, the final kill plays the full gruesome bisection & mutation cutscene before Victory!
    if (res.allInfected) {
      this.run.phase = 'cinematic'
      this.cinematics.startBisection(
        bot.root.position.clone(),
        bot,
        {
          title: '감염 포획 — 신체 절단',
          sub1: `${bot.name}의 비명이 복도에 울려 퍼지며 몸이 두 동강 납니다...`,
          sub2: '제0병동의 모든 참가자가 기괴한 술래로 변이했습니다.',
        },
        sub => this.hooks.subtitle(sub),
        () => {
          this.run.phase = 'won'
          this.finishRun()
        },
      )
    }
  }

  private updateHorrorDirector(dt: number, playerPos: THREE.Vector3): void {
    // 1. Early Corridor Shadow Tease (around 4.5s into survival so imagination fires BEFORE monster appears!)
    if (this.run.role === 'survivor' && !this.shadowTeaseDone && this.run.elapsed > 4.2) {
      this.shadowTeaseDone = true
      this.world.triggerShadowTease()
      this.audio.play('monster_breath', { volume: 0.45, pan: -0.5, rate: 0.88 })
      this.hooks.banner('event.shadowPass')
    }

    // 2. Break Safety Illusion — Nurses' Station (x in [-15.5, -4.6], z in [-5.4, 5.4])
    const inNurses = playerPos.x < -4.7 && playerPos.z > -5.4 && playerPos.z < 5.4
    if (inNurses && !this.nursesVisited && !this.run.nursesBetrayed) {
      this.nursesVisited = true
      this.hooks.banner('event.nursesSafe')
    }
    if (!this.run.nursesBetrayed && this.run.role === 'survivor') {
      if (this.nursesVisited || this.run.generatorsLit >= 1) this.nursesBetrayTimer += dt
      if (this.nursesBetrayTimer > 16 || (inNurses && this.run.elapsed > 26)) {
        this.run.nursesBetrayed = true
        this.world.triggerNursesBetrayal()
        this.audio.play('jumpscare', { volume: 0.72, rate: 0.9 })
        this.cam.addShake(0.55)
        this.hooks.banner('event.nursesBetrayal')
        this.hooks.chat({
          sender: '서지민',
          text: '잠깐, 안전하다던 간호사실 불이 꺼졌어!! 안에서 이상한 소리 나!!',
          danger: true,
        })
        if (this.stalker.aiState !== 'climax_rage') {
          this.stalker.aiState = 'investigate'
          this.stalker.targetPos.set(-9.5, 0, -1.6)
          this.stalker.stateTimer = 9
        }
      }
    }

    // 3. Weaponize Silence + Dynamic Fear & Chase Tempo!
    let closestMonsterDist = 999
    if (this.run.role === 'survivor') {
      closestMonsterDist = this.stalker.root.position.distanceTo(playerPos)
      for (const b of this.bots) {
        if (b.role === 'infected') closestMonsterDist = Math.min(closestMonsterDist, b.root.position.distanceTo(playerPos))
      }
    }

    const silenceZone =
      this.run.role === 'survivor' &&
      this.run.escapeStage !== 'climax' &&
      this.stalker.aiState !== 'chase' &&
      closestMonsterDist < CONFIG.stalker.silenceDropRange &&
      closestMonsterDist > 3.2

    if (silenceZone !== this.run.silenceActive) {
      this.run.silenceActive = silenceZone
      this.audio.setSilenceDrop(silenceZone)
      if (silenceZone) {
        this.hooks.banner('event.silenceDrop')
      }
    }

    const targetFear =
      this.run.role === 'tagger'
        ? 0.15
        : this.run.escapeStage === 'climax'
          ? 0.92
          : THREE.MathUtils.clamp(1 - closestMonsterDist / 16, 0, 1)
    this.fearLevel = THREE.MathUtils.damp(this.fearLevel, targetFear, 3.5, dt)

    if (this.run.escapeStage === 'climax') {
      this.audio.setMusicDynamics(1.0, 1.54)
    } else if (!silenceZone) {
      const chase = this.stalker.aiState === 'chase'
      this.audio.setMusicDynamics(chase ? 0.88 : 0.18 + this.fearLevel * 0.45, chase ? 1.24 : 1.0 + this.fearLevel * 0.12)
    }

    // 4. Psychological Jumpscare Director (unpredictable terrifying stings!)
    if (this.run.role === 'survivor') {
      this.jumpscareTimer -= dt * (1 + this.fearLevel * 0.8)
      if (this.jumpscareTimer <= 0) {
        this.jumpscareTimer = 24 + Math.random() * 18
        const whisperKeys = ['event.jumpscare1', 'event.jumpscare2', 'event.jumpscare3']
        const pick = whisperKeys[Math.floor(Math.random() * whisperKeys.length)]
        this.audio.play('jumpscare', { volume: 0.78, rate: 0.9 + Math.random() * 0.2 })
        this.cam.addShake(0.65)
        this.hooks.jumpscare(pick)
      }
    }

    // 5. Realistic Korean AI Participant Chatter in the Live Chat Box
    this.botChatTimer -= dt
    if (this.botChatTimer <= 0) {
      this.botChatTimer = 11 + Math.random() * 9
      const aliveBots = this.bots.filter(b => b.role === 'survivor')
      if (aliveBots.length > 0) {
        const speaker = aliveBots[this.botChatIdx % aliveBots.length]
        const text = BOT_CHAT_LINES[this.botChatIdx % BOT_CHAT_LINES.length]
        this.botChatIdx += 1
        this.hooks.chat({ sender: speaker.name, text })
      }
    }
  }

  private updateStalkerAI(dt: number, playerPos: THREE.Vector3): void {
    if (this.run.role === 'tagger' || !this.stalker.root.visible) return
    const s = this.stalker
    const canWalk = (x: number, z: number) => isWalkable(x, z, 0.55, false)

    // Phase 1: Keep monster hidden behind corridor walls early on so player only hears wet steps & heavy breathing!
    if (s.aiState === 'shadow_tease') {
      s.stateTimer -= dt
      const wp = HOSPITAL_WAYPOINTS[s.waypointIndex]
      const d = s.moveTowards(new THREE.Vector3(wp.x, 0, wp.z), 2.2, dt, canWalk)
      if (d < 0.8) s.waypointIndex = s.waypointIndex === 7 ? 8 : 7
      if (s.stateTimer <= 0 || this.run.generatorsLit > 0) {
        s.aiState = 'patrol'
        s.waypointIndex = 3
      }
      return
    }

    const distPlayer = s.root.position.distanceTo(playerPos)
    const playerHidden = Boolean(this.player.hidingSpot)

    // Escape Climax: Relentless giant enraged hunt!
    if (this.run.escapeStage === 'climax') {
      s.aiState = 'climax_rage'
      s.moveTowards(playerPos, CONFIG.stalker.climaxSpeed, dt, canWalk)
      if (!playerHidden && distPlayer < CONFIG.stalker.captureRange + 0.2) {
        this.startPlayerBisection(playerPos.clone())
      }
      return
    }

    // Door-Linger Horror Set-Piece: When player hides behind a door/locker, Stalker lingers outside & SLOWLY TURNS THE DOORKNOB!
    if (s.aiState === 'door_linger' && s.lingerDoor) {
      const spot = s.lingerDoor
      const dOutside = s.moveTowards(spot.outsideStalkPos, 2.5, dt, canWalk)
      s.facePoint(spot.insidePos, dt)
      if (dOutside < 0.65) {
        if (!this.doorLingerNotified) {
          this.doorLingerNotified = true
          this.hooks.banner('event.doorStalk')
          this.audio.play('door_handle', { volume: 1.0, rate: 0.82 })
        }
        spot.handleTurnPhase = 0.6
        s.stateTimer -= dt
        // If player panics & makes loud mic noise while hiding -> monster busts in!
        if (this.mic.loud && !this.run.holdingBreath) {
          s.lingerDoor = null
          this.startPlayerBisection(playerPos.clone())
          return
        }
        if (s.stateTimer <= 0 || !playerHidden) {
          s.lingerDoor = null
          this.doorLingerNotified = false
          s.aiState = 'patrol'
          s.waypointIndex = (s.waypointIndex + 2) % HOSPITAL_WAYPOINTS.length
        }
      }
      return
    }

    // Detection check: sight (shorter if flashlight OFF) or loud noise
    const detectRange = this.run.flashlightOn ? CONFIG.stalker.visionRange : CONFIG.stalker.visionRange * 0.52
    if (!playerHidden && (distPlayer < detectRange || (this.mic.loud && distPlayer < CONFIG.stalker.hearingRange))) {
      s.aiState = 'chase'
      s.targetPos.copy(playerPos)
      s.stateTimer = 6.5
    } else if (playerHidden && distPlayer < 9.5 && this.player.hidingSpot) {
      // Transition into nerve-wracking door-knob linger right outside the player's hiding spot!
      s.aiState = 'door_linger'
      s.lingerDoor = this.player.hidingSpot
      s.stateTimer = 5.4
      this.doorLingerNotified = false
      return
    }

    if (s.aiState === 'chase') {
      s.stateTimer -= dt
      s.moveTowards(playerPos, CONFIG.stalker.chaseSpeed, dt, canWalk)
      if (!playerHidden && distPlayer < CONFIG.stalker.captureRange) {
        this.startPlayerBisection(playerPos.clone())
        return
      }
      if (s.stateTimer <= 0 && distPlayer > detectRange + 3) {
        s.aiState = 'patrol'
      }
    } else if (s.aiState === 'investigate') {
      s.stateTimer -= dt
      const d = s.moveTowards(s.targetPos, CONFIG.stalker.investigateSpeed, dt, canWalk)
      if (d < 0.8 || s.stateTimer <= 0) s.aiState = 'patrol'
    } else {
      const wp = HOSPITAL_WAYPOINTS[s.waypointIndex]
      const d = s.moveTowards(new THREE.Vector3(wp.x, 0, wp.z), CONFIG.stalker.patrolSpeed, dt, canWalk)
      if (d < 0.9) s.waypointIndex = (s.waypointIndex + 1) % (HOSPITAL_WAYPOINTS.length - 1)
    }
  }

  private updateBotsAI(dt: number, playerPos: THREE.Vector3): void {
    const canWalk = (x: number, z: number) => isWalkable(x, z, 0.5, false)
    for (const bot of this.bots) {
      if (bot.role === 'survivor') {
        // Flee from Stalker (or from Player when Player is the Tagger!)
        const threatPos = this.run.role === 'tagger' ? playerPos : this.stalker.root.position
        const dThreat = bot.root.position.distanceTo(threatPos)
        if (dThreat < 9.5) {
          const away = bot.root.position.clone().sub(threatPos).setY(0).normalize()
          const fleeTarget = bot.root.position.clone().addScaledVector(away, 5)
          bot.moveTowards(fleeTarget, 3.85, dt, canWalk)
        } else {
          const wp = HOSPITAL_WAYPOINTS[bot.waypointIndex]
          const d = bot.moveTowards(new THREE.Vector3(wp.x, 0, wp.z), 2.75, dt, canWalk)
          if (d < 0.9) bot.waypointIndex = (bot.waypointIndex + 1) % (HOSPITAL_WAYPOINTS.length - 1)
        }

        // In Survivor mode, the AI Stalker can catch & infect AI survivors (turning them into giant mutated taggers too!)
        if (this.run.role === 'survivor' && this.stalker.aiState !== 'shadow_tease') {
          if (bot.root.position.distanceTo(this.stalker.root.position) < 1.55) {
            this.infectSurvivorBot(bot, bot.root.position)
          }
        }
      } else {
        // Mutated giant infected bot hunts remaining living survivors (including the player in survivor mode!)
        let target: THREE.Vector3 | null = null
        let targetBot: Actor | null = null
        let bestD = Infinity
        for (const other of this.bots) {
          if (other.role !== 'survivor') continue
          const d = bot.root.position.distanceTo(other.root.position)
          if (d < bestD) {
            bestD = d
            target = other.root.position
            targetBot = other
          }
        }
        if (this.run.role === 'survivor' && !this.player.hidingSpot) {
          const dp = bot.root.position.distanceTo(playerPos)
          if (dp < bestD) {
            bestD = dp
            target = playerPos
            targetBot = null
          }
        }

        const spd = this.run.escapeStage === 'climax' ? CONFIG.stalker.climaxSpeed * 0.92 : CONFIG.stalker.mutatedSpeed
        if (target) {
          bot.moveTowards(target, spd, dt, canWalk)
          if (bestD < CONFIG.stalker.captureRange) {
            if (targetBot) this.infectSurvivorBot(targetBot, targetBot.root.position)
            else if (this.run.role === 'survivor' && !this.player.hidingSpot) {
              this.startPlayerBisection(playerPos.clone())
              return
            }
          }
        }
      }
    }
  }

  private finishRun(): void {
    if (this.mode === 'ended') return
    this.mode = 'ended'
    this.audio.setSilenceDrop(false)
    this.audio.setMusicDynamics(0.28, 1.0)
    this.hooks.hint(null)
    this.hooks.prompt(null)
    this.hooks.end(this.run)
  }

  render(alpha: number, frameSeconds: number): void {
    this.time += frameSeconds
    this.physics.sync(alpha)

    if (this.mode === 'attract') {
      // Photorealistic slow establishing glide down the flooded psychiatric corridor (planar mirror + volumetric beams!)
      const z = 11.5 - Math.sin(this.time * 0.14) * 5.2
      const swayX = Math.sin(this.time * 0.25) * 0.65
      this.cam.setCinematic(new THREE.Vector3(swayX, 1.65, z), new THREE.Vector3(swayX * 0.4, 1.45, z - 12), 4, 0)
      this.player.updateFlashlight(this.cam.camera, true, 85, this.time, false)
    } else if (this.cinematics.active) {
      this.cinematics.update(frameSeconds, this.cam, this.renderer.gl)
      this.player.updateFlashlight(this.cam.camera, false, this.run.battery, this.time, false)
    } else if (this.run.visionTimer > 0 && this.visionTargetActor) {
      // LIVE PARTICIPANT VISION-PEEKING CAMERA!
      const pose = this.visionTargetActor.getVisionPose()
      this.cam.setCinematic(pose.pos, pose.lookAt, 6, 0)
      this.player.updateFlashlight(this.cam.camera, false, this.run.battery, this.time, false)
    } else {
      const look = this.mode === 'playing' ? this.input.takeLook() : { x: 0, y: 0 }
      if (this.mode === 'playing' && this.tutorial === 'look') {
        this.tutorialLook += Math.abs(look.x) + Math.abs(look.y)
        if (this.tutorialLook > 0.05) this.advanceTutorial('flashlight')
      }
      this.cam.update(this.player.root.position, look, frameSeconds, {
        speed: this.player.horizontalSpeed,
        sprinting: this.input.held('sprint') && this.run.stamina > 8 && !this.run.holdingBreath,
        crouching: this.run.holdingBreath,
        hiding: Boolean(this.player.hidingSpot),
        reducedMotion: this.reducedMotion,
        fear: this.fearLevel,
      })
      this.player.updateFlashlight(
        this.cam.camera,
        this.run.flashlightOn,
        this.run.battery,
        this.time,
        this.run.role === 'tagger',
      )
    }

    // Animate rigged actors + directional footsteps/breathing
    const listener = this.player.root.position
    if (this.stalker.root.visible) {
      this.stalker.animate(frameSeconds, this.time, this.audio, listener, this.cam.yaw)
    }
    for (const bot of this.bots) {
      bot.animate(frameSeconds, this.time, this.audio, listener, this.cam.yaw)
    }
    for (const [id, actor] of this.remoteActors ?? []) {
      const target = this.remoteTargets.get(id)
      if (target) {
        actor.root.position.lerp(new THREE.Vector3(target.x, target.y, target.z), Math.min(1, frameSeconds * 12))
        actor.root.rotation.y = THREE.MathUtils.damp(actor.root.rotation.y, target.yaw, 12, frameSeconds)
      }
      actor.animate(frameSeconds, this.time, this.audio, listener, this.cam.yaw)
    }

    this.fx.update(frameSeconds, this.time, this.cam.camera.position.z)
    this.world.update(frameSeconds, this.time, this.run.silenceActive, this.run.escapeStage === 'climax')

    this.renderer.render(this.world.scene, this.cam.camera, {
      time: this.time,
      motionX: this.cam.velocity.x,
      motionY: this.cam.velocity.y,
      fear: this.fearLevel,
      blood: this.cinematics.bloodOverlay,
      visionMode: this.run.visionTimer > 0 ? 1 : 0,
      reducedMotion: this.reducedMotion,
    })
  }

  /** Direction to the next objective (nearest unlit generator, perimeter fence during climax, or nearest living survivor for tagger). */
  compass(): Compass | null {
    const pos = this.player.root.position
    let target: THREE.Vector3 | undefined
    if (this.run.role === 'tagger') {
      let bestD = Infinity
      for (const b of this.bots) {
        if (b.role !== 'survivor') continue
        const d = b.root.position.distanceToSquared(pos)
        if (d < bestD) {
          bestD = d
          target = b.root.position
        }
      }
    } else if (this.run.escapeStage === 'climax') {
      target = this.world.fencePos
    } else {
      let bestD = Infinity
      for (const g of this.world.generators) {
        if (g.lit) continue
        const d = g.pos.distanceToSquared(pos)
        if (d < bestD) {
          bestD = d
          target = g.pos
        }
      }
    }
    if (!target) return null
    const toTarget = Math.atan2(-(target.x - pos.x), -(target.z - pos.z))
    let angle = toTarget - this.cam.yaw
    angle = Math.atan2(Math.sin(angle), Math.cos(angle))
    return { angle, distance: pos.distanceTo(target), rise: target.y - pos.y }
  }

  private updateTutorial(pos: THREE.Vector3): void {
    if (this.tutorial === 'move' && pos.distanceTo(this.tutorialStart) > 2.2) {
      this.advanceTutorial(this.input.method === 'touch' ? 'flashlight' : 'look')
    }
  }

  private advanceTutorial(next: Hint | null): void {
    this.tutorial = next
    this.tutorialLook = 0
    this.hooks.hint(next)
  }

  project(world: THREE.Vector3): { x: number; y: number } {
    const v = world.clone().project(this.cam.camera)
    const canvas = this.renderer.canvas
    return { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight }
  }
}
