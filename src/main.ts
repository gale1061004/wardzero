import './styles/main.css'
import { Assets } from './engine/assets'
import { Audio, type Sfx } from './engine/audio'
import { I18n, resolveLocale } from './engine/i18n'
import { Input } from './engine/input'
import { GameLoop } from './engine/loop'
import { SAVE_KEY, SaveStore, type PlayerRole, type SaveData } from './engine/save'
import { ASSET_MANIFEST } from './game/assets-manifest'
import type { Game } from './game/game'
import { TouchControls } from './ui/touch'
import { Ui, type OnlineBoardEntry } from './ui/ui'
import { createLeaderboardClient, type LeaderboardClient, type RunTicket } from '../leaderboard.js'
import { createAdminBridge, type AdminEvent } from './admin-bridge'
import { MultiplayerClient } from './multiplayer'

const BOARD_ID = 'wardzero-escape-v1'
const RULES_VERSION = 'v1'

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const firstRun = safeGet(SAVE_KEY) === null
  const save = new SaveStore()
  const i18n = new I18n(resolveLocale(save.data.locale, navigator.languages))
  const input = new Input(canvas)
  const audio = new Audio()
  const assets = new Assets()

  // Non-blocking shared guest online leaderboard client (gracefully falls back to local board when offline).
  const online: LeaderboardClient = createLeaderboardClient({
    identity: 'guest',
    boardId: BOARD_ID,
    rulesVersion: RULES_VERSION,
  })
  let activeTicket: RunTicket | null = null
  let lastSubmittedScore = 0
  let lastSubmittedMs = 0

  let game: Game | undefined
  let lockLostAt = 0
  let lastRunOpts: { role?: PlayerRole; botCount?: number; roomName?: string; roomId?: string } = {}
  let propsPrefetched = false
  const multiplayer = new MultiplayerClient({
    joined: (_room, self, players) => { for (const player of players) if (player.id !== self.id) game?.upsertRemotePlayer(player) },
    playerJoined: player => game?.upsertRemotePlayer(player),
    playerLeft: id => game?.removeRemotePlayer(id),
    pose: player => game?.upsertRemotePlayer(player),
    chat: (sender, text) => ui.pushChat({ sender, text }),
    signal: () => undefined,
    status: text => ui.setMicStatus(false, text, 0),
  })

  const applySettings = (d: SaveData) => {
    input.sensitivity = d.sensitivity
    input.invertY = d.invertY
    audio.setVolumes(d.musicVolume, d.sfxVolume, d.muted)
    if (game) game.reducedMotion = d.reducedMotion
  }

  const refreshOnlineBoard = () => {
    ui.setOnlineBoard({ status: 'loading', entries: [] })
    void online.list(20).then(res => {
      if (!res.ok) {
        ui.setOnlineBoard({
          status: res.error === 'client_upgrade_required' ? 'upgrade' : 'offline',
          entries: [],
          errorCode: res.error,
        })
        return
      }
      const raw = res.value?.entries ?? []
      const entries: OnlineBoardEntry[] = raw.map((e, idx) => ({
        rank: typeof e.rank === 'number' ? e.rank : idx + 1,
        displayName: String(e.displayName || '생존자'),
        score: Number(e.score || 0),
        achievedAt: e.achievedAt,
      }))
      ui.setOnlineBoard({ status: 'ready', entries })
    })
  }

  const beginOnlineRunInBackground = () => {
    activeTicket = null
    void online.ensureGuest(save.data.playerName || '생존자01').then(gRes => {
      if (!gRes.ok) return
      return online.beginRun().then(rRes => {
        if (rRes.ok) activeTicket = rRes.value
      })
    })
  }

  const submitOnlineScore = (displayName: string) => {
    if (!game || game.run.unranked || game.run.score <= 0) return
    const score = Math.min(1000000, Math.max(0, Math.floor(game.run.score)))
    const durationMs = Math.min(1800000, Math.max(1000, Math.round(game.run.elapsed * 1000)))
    lastSubmittedScore = score
    lastSubmittedMs = durationMs
    ui.setOnlineSubmit({ status: 'pending' })

    const runSubmit = async () => {
      if (!activeTicket) {
        const gRes = await online.ensureGuest(displayName)
        if (!gRes.ok) {
          ui.setOnlineSubmit({
            status: gRes.error === 'client_upgrade_required' ? 'upgrade' : 'offline',
            errorCode: gRes.error,
          })
          return
        }
        const bRes = await online.beginRun()
        if (!bRes.ok) {
          ui.setOnlineSubmit({
            status: bRes.error === 'client_upgrade_required' ? 'upgrade' : 'error',
            errorCode: bRes.error,
          })
          return
        }
        activeTicket = bRes.value
      }
      const sRes = await online.submitRun(activeTicket, score, durationMs)
      if (!sRes.ok) {
        ui.setOnlineSubmit({
          status: sRes.error === 'client_upgrade_required' ? 'upgrade' : 'error',
          errorCode: sRes.error,
        })
        return
      }
      const myRank = sRes.value.leaderboard.ok ? sRes.value.leaderboard.value.myRank?.rank : undefined
      ui.setOnlineSubmit({ status: 'ok', rank: myRank })
      refreshOnlineBoard()
    }
    void runSubmit()
  }

  const retryOnlineScore = () => {
    if (!activeTicket) {
      submitOnlineScore(save.data.playerName)
      return
    }
    ui.setOnlineSubmit({ status: 'pending' })
    void online.retryRun(activeTicket).then(res => {
      if (!res.ok) {
        // If retry failed because submit never started, run full submit path
        if (res.error === 'submission_not_started') {
          void online.submitRun(activeTicket!, lastSubmittedScore, lastSubmittedMs)
        }
        ui.setOnlineSubmit({
          status: res.error === 'client_upgrade_required' ? 'upgrade' : 'error',
          errorCode: res.error,
        })
        return
      }
      const myRank = res.value.leaderboard.ok ? res.value.leaderboard.value.myRank?.rank : undefined
      ui.setOnlineSubmit({ status: 'ok', rank: myRank })
      refreshOnlineBoard()
    })
  }

  const startRun = (tutorial: boolean, opts?: { role?: PlayerRole; botCount?: number; roomName?: string; roomId?: string }) => {
    if (!game) return
    lastRunOpts = opts ?? lastRunOpts
    multiplayer.connect({ roomId: lastRunOpts.roomId, create: !lastRunOpts.roomId, roomName: lastRunOpts.roomName, name: save.data.playerName || '생존자', role: lastRunOpts.role || 'survivor' })
    audio.unlock()
    audio.startMusic()
    ui.clearChat()
    game.start(tutorial, lastRunOpts)
    ui.show('hud')
    loop.resetAccumulator()
    input.lockPointer()
    beginOnlineRunInBackground()
    if (!propsPrefetched) {
      propsPrefetched = true
      void prefetchProps()
    }
  }

  const pause = () => {
    if (game?.mode !== 'playing') return
    game.pause()
    ui.show('pause')
    input.unlockPointer()
  }

  const resume = () => {
    if (game?.mode !== 'paused') return
    game.resume()
    ui.show('hud')
    loop.resetAccumulator()
    input.lockPointer()
  }

  const toggleMic = async (): Promise<boolean> => {
    if (!game) return false
    audio.unlock()
    if (game.mic.enabled) {
      game.mic.disable()
      save.update({ micEnabled: false })
      ui.setMicStatus(false, i18n.t('lobby.micOff'), 0)
      return false
    }
    const ok = await game.mic.enable(audio.ctx)
    if (ok && game.mic.mediaStream) void multiplayer.enableVoice(game.mic.mediaStream)
    save.update({ micEnabled: ok })
    ui.setMicStatus(ok, game.mic.statusText, game.mic.level)
    return ok
  }

  const ui = new Ui(i18n, save, audio, input, {
    play: opts => startRun(!save.data.tutorialDone, opts),
    restart: () => startRun(false, lastRunOpts),
    resume,
    quit: () => {
      game?.toTitle()
      ui.show('title')
      input.unlockPointer()
    },
    settings: patch => {
      const qualityChanged = patch.quality !== undefined && patch.quality !== save.data.quality
      save.update(patch)
      applySettings(save.data)
      if (qualityChanged) game?.setQuality(save.data.quality)
    },
    toggleMic,
    retryBoot: () => void runBootPipeline(),
    sendChat: text => {
      multiplayer.sendChat(text)
      ui.pushChat({ sender: save.data.playerName || '나', text })
      audio.play('ui', { volume: 0.4 })
    },
    refreshOnlineBoard,
    submitOnlineScore,
    retryOnlineScore,
  })
  void multiplayer.listRooms().then(rooms => ui.setRooms(rooms))
  createAdminBridge((event: AdminEvent) => {
    if (event.type === 'debug-state') game?.applyAdminState(event.state)
    else if (event.type === 'fake-sponsor' || event.type === 'fake-video') {
      ui.fakeSponsor({ kind: event.type === 'fake-video' ? '영상 후원' : '후원', name: event.name, amount: event.amount, message: event.message, target: event.target, videoUrl: event.type === 'fake-video' ? event.videoUrl : undefined })
    }
  })
  ui.setFaviconUrl(ASSET_MANIFEST.share.favicon)
  ui.show('boot')
  applySettings(save.data)

  // Register all custom AI horror audio URLs immediately
  audio.registerCue('bgm', ASSET_MANIFEST.audio.bgm)
  audio.registerCue('ambience', ASSET_MANIFEST.audio.ambience)
  const sfxNames: Sfx[] = [
    'ui',
    'flashlight',
    'footsteps_wet',
    'monster_breath',
    'door_handle',
    'jumpscare',
    'bisect_gore',
    'monster_melt',
    'car_escape',
    'generator',
  ]
  for (const name of sfxNames) {
    audio.registerCue(name, ASSET_MANIFEST.audio[name])
  }

  // Stage 2: Bounded-concurrency prefetch of hospital prop GLBs once Title/First-play is up
  const prefetchProps = async () => {
    if (!game) return
    const loadProp = async (url: string) => assets.gltf(url).catch(() => undefined)
    const [generator, hospital_bed] = await Promise.all([
      loadProp(ASSET_MANIFEST.models.generator),
      loadProp(ASSET_MANIFEST.models.hospital_bed),
    ])
    game.attachPropModels({ generator, hospital_bed })
    const [vision_device, escape_van] = await Promise.all([
      loadProp(ASSET_MANIFEST.models.vision_device),
      loadProp(ASSET_MANIFEST.models.escape_van),
    ])
    game.attachPropModels({ vision_device, escape_van })
  }

  let loop!: GameLoop

  const runBootPipeline = async () => {
    try {
      ui.setBootProgress(0.08, '엔진 및 물리 시스템 초기화 중...')
      let step = 0
      const bump = (msg: string) => ui.setBootProgress(0.1 + (++step / 6) * 0.88, msg)

      const [{ Game: GameClass }, { Renderer, suggestQuality }, physics] = await Promise.all([
        import('./game/game').then(m => (bump('공포 시뮬레이션 로드 완료'), m)),
        import('./engine/renderer').then(m => (bump('실사 3D 렌더러 초기화 완료'), m)),
        import('./engine/physics').then(m => (bump('물리 엔진 준비 완료'), m)),
        document.fonts.ready.then(() => bump('한글 폰트 준비 완료')),
      ])
      await physics.initPhysics()
      if (firstRun) {
        save.update({ quality: suggestQuality() })
        ui.refreshSettings()
      }

      const renderer = new Renderer(canvas, save.data.quality)
      game = new GameClass(renderer, input, audio, {
        popup: (text, at, kind) => ui.popup(text, at, kind),
        hurt: () => ui.hurt(),
        jumpscare: whisperKey => ui.jumpscare(whisperKey),
        banner: (key, vars) => ui.banner(key, vars),
        chat: msg => ui.pushChat(msg),
        prompt: prompt => ui.setPrompt(prompt),
        subtitle: sub => ui.setSubtitle(sub),
        hint: hint => ui.hint(hint),
        tutorialDone: () => save.update({ tutorialDone: true }),
        end: run => {
          input.unlockPointer()
          window.setTimeout(() => ui.showResults(run), run.phase === 'won' ? 900 : 750)
        },
      })
      game.reducedMotion = save.data.reducedMotion

      // Preload core audio quickly so the atmospheric 3D Title opens fast; stream heavy 3D GLBs right after!
      ui.setBootProgress(0.78, '공포 사운드 및 3D 병동 복원 중...')
      await Promise.all([
        audio.preloadCue('bgm', ASSET_MANIFEST.audio.bgm),
        audio.preloadCue('ambience', ASSET_MANIFEST.audio.ambience),
        audio.preloadCue('ui', ASSET_MANIFEST.audio.ui),
        audio.preloadCue('footsteps_wet', ASSET_MANIFEST.audio.footsteps_wet),
        audio.preloadCue('monster_breath', ASSET_MANIFEST.audio.monster_breath),
        audio.preloadCue('jumpscare', ASSET_MANIFEST.audio.jumpscare),
      ])
      bump('병동 진입 준비 완료')

      const debugHandle: { game: Game; ui: Ui; input: Input; save: SaveStore; online: LeaderboardClient; assetsReady: boolean } = {
        game,
        ui,
        input,
        save,
        online,
        assetsReady: false,
      }

      // Stage 2: Stream rigged character GLBs + hospital props + secondary SFX without blocking cold boot!
      void (async () => {
        const [stalker, survivor] = await Promise.all([
          assets.gltf(ASSET_MANIFEST.models.stalker).catch(() => undefined),
          assets.gltf(ASSET_MANIFEST.models.survivor).catch(() => undefined),
        ])
        game?.attachCharacterModels({ stalker, survivor })
        if (!propsPrefetched) {
          propsPrefetched = true
          await prefetchProps()
        }
        await Promise.all([
          audio.preloadCue('flashlight', ASSET_MANIFEST.audio.flashlight),
          audio.preloadCue('door_handle', ASSET_MANIFEST.audio.door_handle),
          audio.preloadCue('bisect_gore', ASSET_MANIFEST.audio.bisect_gore),
          audio.preloadCue('monster_melt', ASSET_MANIFEST.audio.monster_melt),
          audio.preloadCue('car_escape', ASSET_MANIFEST.audio.car_escape),
          audio.preloadCue('generator', ASSET_MANIFEST.audio.generator),
        ])
        debugHandle.assetsReady = true
      })()

      if (import.meta.env.DEV) {
        const [{ registerGameTuning }, { tuning }] = await Promise.all([
          import('../scripts/manus-tuning/adapter.js'),
          import('./game/tuning'),
        ])
        await registerGameTuning(tuning)
      }

      const g = game
      loop = new GameLoop({
        beforeFrame: frameSeconds => input.update(frameSeconds),
        step: dt => g.step(dt),
        render: (alpha, frameSeconds) => {
          if (input.consume('pause') && performance.now() - lockLostAt > 300) {
            if (g.mode === 'playing') pause()
            else if (g.mode === 'paused' && ui.screen === 'pause') resume()
          }
          ui.frame(frameSeconds)
          loop.paused = g.mode === 'paused'
          g.render(alpha, frameSeconds)
          if (g.mode === 'playing') {
            const pose = g.localPose()
            multiplayer.sendPose(pose.x, pose.y, pose.z, pose.yaw)
          }
          if (ui.screen === 'lobby' && g.mic.enabled) {
            const lv = g.mic.sample(0, false, false, false)
            ui.setMicStatus(true, g.mic.statusText, lv)
          }
          if (g.mode === 'playing' || g.mode === 'ended') {
            ui.updateHud(g.run, g.compass(), g.mic.level)
          }
        },
      })
      loop.start()

      document.addEventListener('pointerlockchange', () => {
        if (!document.pointerLockElement && g.mode === 'playing' && input.method === 'keyboard' && !input.typing) {
          lockLostAt = performance.now()
          pause()
        }
      })
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) pause()
      })
      window.addEventListener('game:pause', pause)
      canvas.addEventListener('click', () => {
        audio.unlock()
        if (g.mode === 'playing' && !input.typing) input.lockPointer()
      })
      new TouchControls(document.getElementById('ui')!, input, () => g.mode === 'playing')

      window.setTimeout(() => ui.show('title'), 200)
      ;(window as unknown as { __game: unknown }).__game = debugHandle
    } catch (err) {
      console.error(err)
      ui.setBootError(String((err as Error)?.message ?? err))
    }
  }

  await runBootPipeline()
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

if (location.pathname === '/admin') {
  void import('./admin')
} else boot().catch(err => {
  console.error(err)
  const el = document.getElementById('ui')
  if (el) el.innerHTML = `<div class="fatal">시작 실패: ${String((err as Error)?.message ?? err).replace(/[<>&]/g, '')}</div>`
})
