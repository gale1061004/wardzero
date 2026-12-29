import type { Audio } from '../engine/audio'
import type { I18n } from '../engine/i18n'
import type { Input } from '../engine/input'
import { insertScore, type PlayerRole, type Quality, type SaveData, type SaveStore } from '../engine/save'
import { ASSET_MANIFEST } from '../game/assets-manifest'
import type { CinematicSubtitle } from '../game/cinematics'
import type { ChatEvent, Compass, Hint, InteractPrompt } from '../game/game'
import { formatClock, stars, type RunState } from '../game/rules'

export type Screen = 'boot' | 'title' | 'lobby' | 'hud' | 'pause' | 'settings' | 'leaderboard' | 'results'

export type LobbyRoom = {
  id: string
  name: string
  role: PlayerRole
  botCount: number
  status: 'waiting' | 'active'
}

export type OnlineBoardEntry = {
  rank?: number
  displayName: string
  score: number
  durationMs?: number
  achievedAt?: string
  isMe?: boolean
}

export type OnlineBoardState = {
  status: 'idle' | 'loading' | 'ready' | 'offline' | 'upgrade' | 'error'
  entries: OnlineBoardEntry[]
  errorCode?: string
}

export type OnlineSubmitState = {
  status: 'idle' | 'pending' | 'ok' | 'error' | 'offline' | 'upgrade'
  rank?: number
  errorCode?: string
}

export type UiActions = {
  play(opts?: { role?: PlayerRole; botCount?: number; roomName?: string }): void
  resume(): void
  restart(): void
  quit(): void
  settings(patch: Partial<SaveData>): void
  toggleMic(): Promise<boolean>
  retryBoot(): void
  sendChat(text: string): void
  refreshOnlineBoard(): void
  submitOnlineScore(name: string): void
  retryOnlineScore(): void
}

const ICON = {
  ward: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3Z" fill="currentColor"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6Z" fill="currentColor"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 20 12 15 4 20Z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1.5" fill="currentColor"/><rect x="14" y="4" width="5" height="16" rx="1.5" fill="currentColor"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 18v4m-4 0h8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H8l-4 4V5Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>',
}

const GLYPH = {
  keyboard: { keys: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', select: '<kbd>Enter</kbd>', back: '<kbd>Esc</kbd>' },
  gamepad: { keys: '<kbd class="round">L</kbd>', stickR: '<kbd class="round">R</kbd>', select: '<kbd class="round a">A</kbd>', back: '<kbd class="round b">B</kbd>' },
}

const INITIAL_ROOMS: LobbyRoom[] = [
  { id: 'room-1', name: '제0병동 야간 수색조', role: 'survivor', botCount: 3, status: 'waiting' },
  { id: 'room-2', name: '격리병동 감염 술래잡기', role: 'tagger', botCount: 4, status: 'waiting' },
  { id: 'room-3', name: '간호사실 정적 챌린지', role: 'survivor', botCount: 2, status: 'active' },
  { id: 'room-4', name: '지하 영안실 탈출방', role: 'survivor', botCount: 3, status: 'waiting' },
]

export class Ui {
  screen: Screen = 'boot'
  private readonly root: HTMLElement
  private readonly stack: Screen[] = []
  private hudCache = new Map<string, string>()
  private hintKey: Hint | null = null
  private navRepeat = 0
  private lastRun?: RunState
  private savedRank = -1
  private lastMethod = ''
  private rooms: LobbyRoom[] = [...INITIAL_ROOMS]
  private createRole: PlayerRole = 'survivor'
  private createBots = 3
  private boardTab: 'online' | 'local' = 'online'
  private onlineBoard: OnlineBoardState = { status: 'idle', entries: [] }
  private onlineSubmit: OnlineSubmitState = { status: 'idle' }
  private chatOpen = false
  private chatMessages: ChatEvent[] = []
  private jumpscareTimer = 0

  constructor(
    private readonly i18n: I18n,
    private readonly save: SaveStore,
    private readonly audio: Audio,
    private readonly input: Input,
    private readonly actions: UiActions,
  ) {
    this.createRole = save.data.role
    this.root = document.getElementById('ui')!
    this.root.innerHTML = this.template()
    this.root.addEventListener('click', e => this.onClick(e))
    this.root.addEventListener('input', e => this.onInput(e))
    this.root.addEventListener('submit', e => this.onSubmit(e))
    this.root.addEventListener('focusin', e => {
      const el = e.target as HTMLElement
      if (el.matches('input[type="text"]')) this.input.typing = true
      if (el.matches('.btn, .seg button, .toggle')) this.audio.play('ui', { volume: 0.45 })
    })
    this.root.addEventListener('focusout', e => {
      const el = e.target as HTMLElement
      if (el.matches('input[type="text"]')) this.input.typing = false
    })
    window.addEventListener('keydown', e => this.onKey(e))
    i18n.onChange(() => this.translate())
    this.translate()
    this.refreshSettings()
    this.renderLobbyRooms()
  }

  // ─── Screens ────────────────────────────────────────────────────────────

  show(screen: Screen): void {
    this.stack.length = 0
    this.setScreen(screen)
  }

  push(screen: Screen): void {
    this.stack.push(this.screen)
    this.setScreen(screen)
  }

  back(): void {
    const prev = this.stack.pop()
    if (prev) this.setScreen(prev)
    else if (this.screen === 'pause') this.actions.resume()
    else if (this.screen === 'lobby') this.show('title')
  }

  private setScreen(screen: Screen): void {
    this.screen = screen
    if (screen !== 'hud') this.setChatOpen(false)
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-screen]')) {
      const active =
        el.dataset.screen === screen ||
        (el.dataset.screen === 'hud' &&
          (screen === 'pause' || screen === 'results' || (screen === 'settings' && this.stack.includes('pause'))))
      el.classList.toggle('is-active', active)
      el.setAttribute('aria-hidden', String(!active))
    }
    this.root.dataset.activeScreen = screen
    this.root.querySelector('[data-screen="hud"]')?.classList.toggle('is-gameplay-pc', screen === 'hud')
    if (screen === 'title') this.renderBest()
    if (screen === 'lobby') this.renderLobbyRooms()
    if (screen === 'leaderboard') {
      this.actions.refreshOnlineBoard()
      this.renderLeaderboard()
    }
    requestAnimationFrame(() => {
      const first = this.navItems()[0]
      if (first && this.input.method !== 'touch' && screen !== 'hud') first.focus({ preventScroll: true })
      else (document.activeElement as HTMLElement | null)?.blur?.()
    })
  }

  setBootProgress(progress: number, statusText?: string): void {
    this.q<HTMLElement>('.boot-bar i').style.transform = `scaleX(${Math.max(0.04, Math.min(1, progress))})`
    if (statusText) this.q('.boot-label').textContent = statusText
    this.q('.boot-error').classList.add('is-hidden')
  }

  setBootError(message?: string): void {
    const err = this.q('.boot-error')
    err.classList.remove('is-hidden')
    this.q('.boot-error-msg').textContent = message || this.i18n.t('boot.error')
  }

  setFaviconUrl(url: string): void {
    const img = this.root.querySelector<HTMLImageElement>('.boot-icon')
    if (img) img.src = url
  }

  setMicStatus(enabled: boolean, statusText: string, liveLevel = 0): void {
    const label = this.root.querySelector<HTMLElement>('.lobby-mic-state')
    if (label) {
      label.textContent = statusText || (enabled ? this.i18n.t('lobby.micOn') : this.i18n.t('lobby.micOff'))
      label.classList.toggle('is-on', enabled)
    }
    const bar = this.root.querySelector<HTMLElement>('.lobby-mic-meter i')
    if (bar) bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, liveLevel))})`
  }

  // ─── In-Game HUD & Horror Overlays ─────────────────────────────────────

  updateHud(run: RunState, compass: Compass | null, micLevel = 0): void {
    // Objective text
    const objText =
      run.role === 'tagger'
        ? this.i18n.t('hud.objective.tagger', { cur: run.infections, total: run.survivorsTotal })
        : run.escapeStage === 'climax'
          ? this.i18n.t('hud.objective.climax')
          : this.i18n.t('hud.objective.explore', { cur: run.generatorsLit, total: run.generatorsTotal })
    this.set('objective', objText)
    this.q('.hud-objective').classList.toggle('is-climax', run.escapeStage === 'climax')
    this.set('score', run.score.toLocaleString('ko-KR'))
    this.set('alive', this.i18n.t('hud.alive', { alive: run.survivorsAlive, infected: run.infectedCount }))
    this.set('clock', formatClock(run.timeLeft))

    const clockEl = this.q('.hud-clock')
    clockEl.classList.toggle('is-low', run.timeLeft <= 45 || run.escapeStage === 'climax')

    const compassEl = this.q<HTMLElement>('.hud-compass')
    compassEl.classList.toggle('is-hidden', !compass || run.phase === 'cinematic')
    if (compass) {
      this.q<HTMLElement>('.hud-compass-arrow').style.transform = `rotate(${-compass.angle}rad)`
      this.set('distance', this.i18n.t('hud.nearest', { m: Math.round(compass.distance) }))
    }

    // Silence drop chilling indicator
    this.q('.hud-silence').classList.toggle('is-active', run.silenceActive && run.phase === 'playing')

    // Battery, Stamina, Noise/Mic Bars
    this.q<HTMLElement>('.meter-battery i').style.transform = `scaleX(${Math.max(0, run.battery / 100)})`
    this.q('.meter-battery').classList.toggle('is-low', run.battery < 26)
    this.q<HTMLElement>('.meter-stamina i').style.transform = `scaleX(${Math.max(0, run.stamina / 100)})`

    const noise = Math.max(run.noiseLevel, micLevel)
    this.q<HTMLElement>('.meter-noise i').style.transform = `scaleX(${Math.max(0.03, Math.min(1, noise))})`
    const noiseWrap = this.q('.meter-noise')
    noiseWrap.classList.toggle('is-loud', noise > (run.silenceActive ? 0.36 : 0.58))
    const micStateText = run.holdingBreath
      ? this.i18n.t('hud.mic.breath')
      : noise > 0.52
        ? this.i18n.t('hud.mic.loud')
        : this.i18n.t('hud.mic.silent')
    this.set('micState', micStateText)

    // Vision-Peeking charges & CCTV Frame
    this.set('vision', this.i18n.t('hud.vision.ready', { n: run.visionCharges }))
    const cctv = this.q('.cctv-overlay')
    const peeking = run.visionTimer > 0 && run.phase === 'playing'
    cctv.classList.toggle('is-active', peeking)
    if (peeking) {
      this.set('cctvTarget', `${run.visionTargetName} · ${run.visionTimer.toFixed(1)}s`)
    }

    // Hiding vignette badge
    this.q('.hud-hide-badge').classList.toggle('is-active', run.hiding && run.phase === 'playing')

    // Hide interactive HUD chrome during full-bleed 3D cutscenes so bisection/melting/side-mirror shine cleanly!
    this.q('[data-screen="hud"]').classList.toggle('is-cinematic', run.phase === 'cinematic')
  }

  setPrompt(prompt: InteractPrompt | null): void {
    const el = this.q('.hud-prompt')
    if (!prompt) {
      el.classList.remove('is-active')
      return
    }
    el.textContent = this.i18n.t(prompt.key)
    el.classList.add('is-active')
  }

  setSubtitle(sub: CinematicSubtitle | null): void {
    const bar = this.q('.cinema-sub')
    if (!sub) {
      bar.classList.remove('is-active')
      return
    }
    this.q('.cinema-sub-title').textContent = sub.title
    this.q('.cinema-sub-line').textContent = sub.line
    bar.classList.add('is-active')
  }

  popup(text: string, at: { x: number; y: number }, kind: 'score' | 'hurt'): void {
    const el = document.createElement('div')
    el.className = `popup popup-${kind}`
    el.textContent = text
    el.style.left = `${at.x}px`
    el.style.top = `${at.y}px`
    this.q('.popups').append(el)
    el.addEventListener('animationend', () => el.remove())
  }

  hurt(): void {
    const v = this.q('.hurt-vignette')
    v.classList.remove('flash')
    void (v as HTMLElement).offsetWidth
    v.classList.add('flash')
  }

  jumpscare(whisperKey: string): void {
    const el = this.q('.jumpscare-flash')
    this.q('.jumpscare-text').textContent = this.i18n.t(whisperKey)
    el.classList.remove('is-active')
    void (el as HTMLElement).offsetWidth
    el.classList.add('is-active')
    this.jumpscareTimer = 0.85
  }

  banner(key: string, vars?: Record<string, string | number>): void {
    const el = this.q('.banner')
    el.textContent = this.i18n.t(key, vars)
    el.classList.remove('show')
    void (el as HTMLElement).offsetWidth
    el.classList.add('show')
  }

  fakeSponsor(event: { kind: '후원' | '영상 후원'; name: string; amount: number; message: string; target: string; videoUrl?: string }): void {
    const el = this.q('.fake-sponsor')
    el.innerHTML = `<b>테스트 ${event.kind}</b><strong>${event.name} · ${event.amount.toLocaleString('ko-KR')}원</strong><span>${event.message}</span><small>대상: ${event.target}${event.videoUrl ? ` · 링크: ${event.videoUrl}` : ''}</small>`
    el.classList.remove('show')
    void (el as HTMLElement).offsetWidth
    el.classList.add('show')
  }

  hint(hint: Hint | null): void {
    this.hintKey = hint
    this.renderHint()
  }

  private renderHint(): void {
    const el = this.q('.hint')
    const hint = this.hintKey
    if (!hint) {
      el.classList.remove('is-active')
      return
    }
    const method = this.input.method
    const glyph = method === 'gamepad' ? GLYPH.gamepad : GLYPH.keyboard
    const key = hint === 'escape' ? 'hint.escape' : `hint.${hint}.${method}`
    const vars = { keys: glyph.keys, stick: hint === 'look' ? GLYPH.gamepad.stickR : GLYPH.gamepad.keys }
    el.querySelector('span')!.innerHTML = this.i18n.t(key, vars)
    el.classList.add('is-active')
  }

  // ─── Live Chat Box ─────────────────────────────────────────────────────

  pushChat(msg: ChatEvent): void {
    this.chatMessages.push(msg)
    if (this.chatMessages.length > 7) this.chatMessages.shift()
    const ul = this.q('.chat-log')
    ul.innerHTML = ''
    for (const m of this.chatMessages) {
      const li = document.createElement('li')
      if (m.system) li.classList.add('is-sys')
      if (m.danger) li.classList.add('is-danger')
      const who = document.createElement('b')
      who.textContent = `${m.sender}`
      const txt = document.createElement('span')
      txt.textContent = m.text
      li.append(who, txt)
      ul.append(li)
    }
    ul.scrollTop = ul.scrollHeight
  }

  clearChat(): void {
    this.chatMessages = []
    this.q('.chat-log').innerHTML = ''
  }

  setChatOpen(open: boolean): void {
    this.chatOpen = open
    const box = this.q('.chat-box')
    box.classList.toggle('is-open', open)
    const field = this.q<HTMLInputElement>('.chat-input')
    if (open) {
      this.input.unlockPointer()
      this.input.typing = true
      requestAnimationFrame(() => field.focus())
    } else {
      field.blur()
      this.input.typing = false
    }
  }

  // ─── Lobby (Room List, Create Room, Join Room) ─────────────────────────

  private renderLobbyRooms(): void {
    const ul = this.q('.room-list')
    ul.innerHTML = ''
    for (const r of this.rooms) {
      const li = document.createElement('li')
      li.className = 'room-item'
      const info = document.createElement('div')
      info.className = 'room-info'
      const name = document.createElement('strong')
      name.textContent = r.name
      const meta = document.createElement('small')
      const roleLabel = r.role === 'tagger' ? this.i18n.t('lobby.role.tagger') : this.i18n.t('lobby.role.survivor')
      const statusLabel = r.status === 'waiting' ? this.i18n.t('lobby.status.waiting') : this.i18n.t('lobby.status.active')
      meta.textContent = `${roleLabel} · ${this.i18n.t('lobby.players', { cur: r.botCount + 1, max: 5 })} · ${statusLabel}`
      info.append(name, meta)

      const btn = document.createElement('button')
      btn.className = 'btn btn-small'
      btn.dataset.action = 'join-room'
      btn.dataset.roomId = r.id
      btn.dataset.nav = ''
      btn.innerHTML = `<span>${this.i18n.t('lobby.join')}</span>`
      li.append(info, btn)
      ul.append(li)
    }

    for (const b of this.qa<HTMLButtonElement>('[data-lobby-role] button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === this.createRole))
    }
    for (const b of this.qa<HTMLButtonElement>('[data-lobby-bots] button')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.value) === this.createBots))
    }
  }

  // ─── Online & Local Leaderboard ────────────────────────────────────────

  setOnlineBoard(state: OnlineBoardState): void {
    this.onlineBoard = state
    if (this.screen === 'leaderboard') this.renderLeaderboard()
  }

  setOnlineSubmit(state: OnlineSubmitState): void {
    this.onlineSubmit = state
    this.renderOnlineSubmitStatus()
  }

  private renderOnlineSubmitStatus(): void {
    const el = this.q('.results-online')
    const msg = this.q('.results-online-msg')
    const retryBtn = this.q('.results-online-retry')
    const s = this.onlineSubmit
    el.classList.toggle('is-hidden', s.status === 'idle')
    retryBtn.classList.toggle('is-hidden', s.status !== 'error')
    if (s.status === 'pending') msg.textContent = this.i18n.t('leaderboard.submitPending')
    else if (s.status === 'ok') msg.textContent = this.i18n.t('leaderboard.submitOk', { rank: s.rank ?? 1 })
    else if (s.status === 'offline') msg.textContent = this.i18n.t('leaderboard.offline')
    else if (s.status === 'upgrade') msg.textContent = this.i18n.t('leaderboard.upgrade')
    else if (s.status === 'error') msg.textContent = this.i18n.t('leaderboard.submitFail', { code: s.errorCode ?? 'error' })
  }

  private renderLeaderboard(): void {
    for (const b of this.qa<HTMLButtonElement>('[data-board-tab]')) {
      b.setAttribute('aria-pressed', String(b.dataset.boardTab === this.boardTab))
    }
    const list = this.q('.board')
    const statusEl = this.q('.board-status')

    if (this.boardTab === 'online') {
      const ob = this.onlineBoard
      if (ob.status === 'loading') {
        statusEl.textContent = this.i18n.t('leaderboard.loading')
        statusEl.classList.remove('is-hidden')
        list.innerHTML = ''
        return
      }
      if (ob.status === 'offline' || ob.status === 'error') {
        statusEl.textContent = this.i18n.t('leaderboard.offline')
        statusEl.classList.remove('is-hidden')
        list.innerHTML = ''
        return
      }
      if (ob.status === 'upgrade') {
        statusEl.textContent = this.i18n.t('leaderboard.upgrade')
        statusEl.classList.remove('is-hidden')
        list.innerHTML = ''
        return
      }
      statusEl.classList.add('is-hidden')
      if (ob.entries.length === 0) {
        list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.empty')}</li>`
        return
      }
      list.innerHTML = ob.entries
        .map((e, i) => {
          const timeLabel = e.durationMs
            ? formatClock(Math.round(e.durationMs / 1000))
            : e.achievedAt
              ? e.achievedAt.slice(5, 10)
              : '--:--'
          return `<li class="${e.isMe ? 'is-me' : ''}"><b>${e.rank ?? i + 1}</b><span class="board-name"></span><span>${timeLabel}</span><em>${e.score.toLocaleString('ko-KR')}</em></li>`
        })
        .join('')
      list.querySelectorAll('.board-name').forEach((el, i) => (el.textContent = ob.entries[i].displayName))
      return
    }

    statusEl.classList.add('is-hidden')
    const board = this.save.data.leaderboard
    if (board.length === 0) {
      list.innerHTML = `<li class="board-empty">${this.i18n.t('leaderboard.empty')}</li>`
      return
    }
    list.innerHTML = board
      .map(
        (e, i) =>
          `<li class="${i === this.savedRank ? 'is-me' : ''}"><b>${i + 1}</b><span class="board-name"></span><span>${formatClock(e.seconds)}</span><em>${e.score.toLocaleString('ko-KR')}</em></li>`,
      )
      .join('')
    list.querySelectorAll('.board-name').forEach((el, i) => (el.textContent = board[i].name))
  }

  // ─── Results ────────────────────────────────────────────────────────────

  showResults(run: RunState): void {
    this.lastRun = run
    this.savedRank = -1
    this.onlineSubmit = { status: 'idle' }
    const won = run.phase === 'won'
    const el = this.q('[data-screen="results"]')
    el.classList.toggle('is-won', won)

    const titleKey = won
      ? run.role === 'tagger'
        ? 'results.won.tagger'
        : 'results.won'
      : run.loseReason === 'time'
        ? 'results.lost.time'
        : 'results.lost.caught'
    this.q('.results-title').setAttribute('data-i18n', titleKey)

    const n = stars(run)
    for (const [i, s] of this.qa('.results-stars .star').entries()) {
      s.classList.toggle('is-on', i < n)
      ;(s as HTMLElement).style.animationDelay = `${0.3 + i * 0.2}s`
    }

    const fmt = (v: number) => v.toLocaleString('ko-KR')
    this.q('.r-metric-label').setAttribute('data-i18n', run.role === 'tagger' ? 'results.infections' : 'results.generators')
    this.q('.r-metric-val').textContent =
      run.role === 'tagger' ? `${run.infections} / ${run.survivorsTotal}` : `${run.generatorsLit} / ${run.generatorsTotal}`
    this.q('.r-time').textContent = formatClock(run.elapsed)
    this.q('.r-stealth').textContent = `+${fmt(run.stealthBonus + run.timeBonus)}`
    this.q('.r-escape').textContent = `+${fmt(run.escapeBonus)}`
    this.q('.r-total').textContent = fmt(run.score)

    const best = this.save.data.leaderboard[0]?.score ?? 0
    this.q('.results-best').classList.toggle('is-active', !run.unranked && run.score > best && run.score > 0)

    const form = this.q('.results-save')
    form.classList.toggle('is-hidden', run.unranked || run.score <= 0)
    form.classList.remove('is-saved')
    this.q<HTMLInputElement>('.results-name').value = this.save.data.playerName
    this.q('.results-rank').textContent = ''
    this.renderOnlineSubmitStatus()
    this.translate()
    this.show('results')
  }

  private entry(run: RunState) {
    return {
      name: this.q<HTMLInputElement>('.results-name')?.value.trim().slice(0, 16) || this.save.data.playerName,
      score: run.score,
      seconds: Math.round(run.elapsed),
      at: Date.now(),
    }
  }

  private saveScore(): void {
    if (!this.lastRun || this.lastRun.unranked || this.savedRank >= 0) return
    const entry = this.entry(this.lastRun)
    const { board, rank } = insertScore(this.save.data.leaderboard, entry)
    this.save.update({ leaderboard: board, playerName: entry.name })
    this.savedRank = rank
    this.q('.results-save').classList.add('is-saved')
    this.q('.results-rank').textContent = rank >= 0 ? this.i18n.t('results.rank', { rank: rank + 1 }) : ''
    this.audio.play('ui', { volume: 0.7 })
    this.actions.submitOnlineScore(entry.name)
  }

  private renderBest(): void {
    const best = this.save.data.leaderboard[0]?.score ?? 0
    const el = this.q('.title-best')
    el.classList.toggle('is-hidden', best <= 0)
    el.textContent = this.i18n.t('menu.best', { score: best.toLocaleString('ko-KR') })
  }

  // ─── Settings ───────────────────────────────────────────────────────────

  refreshSettings(): void {
    const d = this.save.data
    this.q<HTMLInputElement>('[name="musicVolume"]').value = String(d.musicVolume)
    this.q<HTMLInputElement>('[name="sfxVolume"]').value = String(d.sfxVolume)
    this.q<HTMLInputElement>('[name="sensitivity"]').value = String(d.sensitivity)
    for (const t of this.qa<HTMLButtonElement>('.toggle')) {
      const key = t.dataset.setting as 'muted' | 'micEnabled' | 'invertY' | 'reducedMotion'
      const on = d[key] === true
      t.setAttribute('aria-pressed', String(on))
      t.querySelector('span')!.setAttribute('data-i18n', on ? 'settings.on' : 'settings.off')
    }
    for (const b of this.qa<HTMLButtonElement>('.seg[data-setting="quality"] button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === d.quality))
    }
    for (const r of this.qa<HTMLInputElement>('input[type="range"]')) {
      r.style.setProperty('--fill', `${((Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100}%`)
    }
    this.translate()
  }

  // ─── Events ─────────────────────────────────────────────────────────────

  private onClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-action], .toggle, .seg button, [data-board-tab]',
    )
    if (!target) return
    this.audio.unlock()

    if (target.dataset.boardTab) {
      this.boardTab = target.dataset.boardTab as 'online' | 'local'
      if (this.boardTab === 'online') this.actions.refreshOnlineBoard()
      this.renderLeaderboard()
      this.audio.play('ui', { volume: 0.6 })
      return
    }

    if (target.matches('.toggle')) {
      const key = target.dataset.setting as 'muted' | 'micEnabled' | 'invertY' | 'reducedMotion'
      if (key === 'micEnabled') {
        void this.actions.toggleMic().then(() => this.refreshSettings())
      } else {
        this.actions.settings({ [key]: !this.save.data[key] })
        this.refreshSettings()
      }
      this.audio.play('ui', { volume: 0.6 })
      return
    }

    if (target.matches('.seg button')) {
      const parent = target.parentElement!
      if (parent.dataset.setting === 'quality') {
        this.actions.settings({ quality: target.dataset.value as Quality })
        this.refreshSettings()
      } else if (parent.hasAttribute('data-lobby-role')) {
        this.createRole = target.dataset.value as PlayerRole
        this.save.update({ role: this.createRole })
        this.renderLobbyRooms()
      } else if (parent.hasAttribute('data-lobby-bots')) {
        this.createBots = Number(target.dataset.value)
        this.renderLobbyRooms()
      }
      this.audio.play('ui', { volume: 0.6 })
      return
    }

    const action = target.dataset.action
    switch (action) {
      case 'play':
        this.actions.play({ role: this.save.data.role, botCount: this.createBots, roomName: '제0병동 야간 수색조' })
        break
      case 'lobby':
        this.push('lobby')
        break
      case 'join-room': {
        const room = this.rooms.find(r => r.id === target.dataset.roomId)
        if (room) {
          this.save.update({ role: room.role })
          this.actions.play({ role: room.role, botCount: room.botCount, roomName: room.name })
        }
        break
      }
      case 'create-room': {
        const nameInput = this.q<HTMLInputElement>('.lobby-room-input')
        const roomName = nameInput.value.trim().slice(0, 24) || '제0병동 신규 격리방'
        const created: LobbyRoom = {
          id: `room-${Date.now()}`,
          name: roomName,
          role: this.createRole,
          botCount: this.createBots,
          status: 'waiting',
        }
        this.rooms.unshift(created)
        if (this.rooms.length > 6) this.rooms.pop()
        nameInput.value = ''
        this.renderLobbyRooms()
        this.save.update({ role: created.role })
        this.actions.play({ role: created.role, botCount: created.botCount, roomName: created.name })
        break
      }
      case 'test-mic':
        void this.actions.toggleMic()
        break
      case 'resume':
        this.actions.resume()
        break
      case 'restart':
        this.actions.restart()
        break
      case 'quit':
        this.actions.quit()
        break
      case 'settings':
        this.push('settings')
        break
      case 'leaderboard':
        this.push('leaderboard')
        break
      case 'back':
        this.back()
        break
      case 'save-score':
        this.saveScore()
        break
      case 'retry-online':
        this.actions.retryOnlineScore()
        break
      case 'retry-boot':
        this.actions.retryBoot()
        break
      case 'pause':
        window.dispatchEvent(new CustomEvent('game:pause'))
        break
      case 'toggle-chat':
        this.setChatOpen(!this.chatOpen)
        break
    }
  }

  private onSubmit(e: Event): void {
    const form = e.target as HTMLFormElement
    if (!form.matches('.chat-form')) return
    e.preventDefault()
    const field = this.q<HTMLInputElement>('.chat-input')
    const text = field.value.trim().slice(0, 80)
    field.value = ''
    if (text) this.actions.sendChat(text)
    this.setChatOpen(false)
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLInputElement
    if (el.type !== 'range') return
    el.style.setProperty('--fill', `${((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100}%`)
    this.actions.settings({ [el.name]: Number(el.value) } as Partial<SaveData>)
  }

  private onKey(e: KeyboardEvent): void {
    if (this.screen === 'boot') return
    if (this.screen === 'hud') {
      if (this.chatOpen && e.code === 'Escape') {
        e.preventDefault()
        this.input.consume('pause')
        this.setChatOpen(false)
      }
      return
    }
    const typing = (e.target as HTMLElement).matches?.('input[type="text"]')
    if ((e.code === 'Escape' || (e.code === 'Backspace' && !typing)) && this.screen !== 'title') {
      if (this.screen !== 'pause' && this.screen !== 'results') {
        e.preventDefault()
        this.input.consume('pause')
        this.back()
      }
      return
    }
    if (!typing && (e.code === 'ArrowDown' || e.code === 'ArrowUp')) {
      e.preventDefault()
      this.moveFocus(e.code === 'ArrowDown' ? 1 : -1)
    }
  }

  frame(frameSeconds: number): void {
    if (this.jumpscareTimer > 0) {
      this.jumpscareTimer = Math.max(0, this.jumpscareTimer - frameSeconds)
      if (this.jumpscareTimer === 0) this.q('.jumpscare-flash').classList.remove('is-active')
    }
    if (this.input.method !== this.lastMethod) {
      this.lastMethod = this.input.method
      this.renderPrompts()
      this.renderHint()
    }
    if (this.screen === 'hud') {
      if (!this.chatOpen && this.input.consume('chat')) {
        this.setChatOpen(true)
      }
      return
    }
    if (this.screen === 'boot') return
    if (this.input.method !== 'gamepad') {
      this.input.consume('confirm')
      this.input.consume('back')
      return
    }
    const y = this.input.move.y
    const x = this.input.move.x
    this.navRepeat = Math.max(0, this.navRepeat - frameSeconds)
    const active = document.activeElement as HTMLElement | null
    if (Math.abs(y) > 0.6 && this.navRepeat <= 0) {
      this.moveFocus(y < 0 ? 1 : -1)
      this.navRepeat = 0.22
    } else if (Math.abs(x) > 0.6 && this.navRepeat <= 0 && active?.matches('input[type="range"]')) {
      const r = active as HTMLInputElement
      r.value = String(Number(r.value) + Math.sign(x) * Number(r.step || 0.1))
      r.dispatchEvent(new Event('input', { bubbles: true }))
      this.navRepeat = 0.12
    } else if (Math.abs(x) > 0.6 && this.navRepeat <= 0 && active?.parentElement?.matches('.seg')) {
      const sib = (Math.sign(x) > 0 ? active.nextElementSibling : active.previousElementSibling) as HTMLElement | null
      sib?.focus()
      this.navRepeat = 0.22
    } else if (Math.abs(y) < 0.3 && Math.abs(x) < 0.3) {
      this.navRepeat = 0
    }
    if (this.input.consume('confirm')) (document.activeElement as HTMLElement | null)?.click()
    if (this.input.consume('back') && this.screen !== 'title') this.back()
  }

  private navItems(): HTMLElement[] {
    const screen = this.q(`[data-screen="${this.screen}"]`)
    return [...screen.querySelectorAll<HTMLElement>('[data-nav]')].filter(el => el.offsetParent !== null && !el.closest('.is-hidden'))
  }

  private moveFocus(dir: 1 | -1): void {
    const items = this.navItems()
    if (items.length === 0) return
    const rows: HTMLElement[][] = []
    for (const el of items) {
      const seg = el.parentElement?.matches('.seg') ? el.parentElement : null
      const last = rows[rows.length - 1]
      if (seg && last && last[0].parentElement === seg) last.push(el)
      else rows.push([el])
    }
    const current = rows.findIndex(r => r.includes(document.activeElement as HTMLElement))
    const next = rows[(current + dir + rows.length) % rows.length]
    ;(next.find(el => el.getAttribute('aria-pressed') === 'true') ?? next[0]).focus()
  }

  private translate(): void {
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = this.i18n.t(el.dataset.i18n!)
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n-label]')) el.setAttribute('aria-label', this.i18n.t(el.dataset.i18nLabel!))
    for (const el of this.root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = this.i18n.t(el.dataset.i18nPlaceholder!)
    this.renderPrompts()
    this.renderHint()
    if (this.screen === 'title') this.renderBest()
    if (this.screen === 'lobby') this.renderLobbyRooms()
    if (this.screen === 'leaderboard') this.renderLeaderboard()
    this.hudCache.clear()
    document.title = this.i18n.t('game.title')
  }

  renderPrompts(): void {
    const g = this.input.method === 'gamepad' ? GLYPH.gamepad : GLYPH.keyboard
    const html =
      this.input.method === 'touch'
        ? ''
        : `<span>${g.select} ${this.i18n.t('prompt.select')}</span><span>${g.back} ${this.i18n.t('prompt.back')}</span>`
    for (const el of this.qa('.prompts')) el.innerHTML = html
  }

  private set(slot: string, html: string): boolean {
    if (this.hudCache.get(slot) === html) return false
    this.hudCache.set(slot, html)
    this.q(`[data-slot="${slot}"]`).innerHTML = html
    return true
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.root.querySelector<T>(sel)!
  }

  private qa<T extends HTMLElement = HTMLElement>(sel: string): T[] {
    return [...this.root.querySelectorAll<T>(sel)]
  }

  private template(): string {
    const range = (name: string, label: string, min: number, max: number, step: number) =>
      `<label class="row"><span data-i18n="${label}"></span><input data-nav type="range" name="${name}" min="${min}" max="${max}" step="${step}"></label>`
    const toggle = (setting: string, label: string) =>
      `<div class="row"><span data-i18n="${label}"></span><button data-nav class="toggle" data-setting="${setting}" aria-pressed="false"><i></i><span></span></button></div>`

    return /* html */ `
<section class="screen screen-boot is-active" data-screen="boot">
  <img class="boot-icon" src="${ASSET_MANIFEST.share.favicon}" alt="제0병동: 사일런스" />
  <div class="boot-logo" data-i18n="game.title"></div>
  <div class="boot-bar"><i></i></div>
  <div class="boot-label" data-i18n="boot.loading"></div>
  <div class="boot-error is-hidden">
    <p class="boot-error-msg" data-i18n="boot.error"></p>
    <button data-nav class="btn btn-small btn-primary" data-action="retry-boot"><span data-i18n="boot.retry"></span></button>
  </div>
</section>

<section class="screen screen-title" data-screen="title">
  <div class="title-vignette"></div>
  <div class="title-best is-hidden"></div>
  <div class="title-block">
    <div class="title-badge" data-i18n="game.subtitle"></div>
    <div class="logo">
      <span class="logo-gem">${ICON.ward}</span>
      <h1 class="logo-text" data-i18n="game.title"></h1>
    </div>
    <p class="tagline" data-i18n="game.tagline"></p>
    <nav class="menu">
      <button data-nav class="btn btn-primary" data-action="play"><span data-i18n="menu.play"></span></button>
      <button data-nav class="btn" data-action="lobby"><span data-i18n="menu.lobby"></span></button>
      <button data-nav class="btn" data-action="leaderboard"><span data-i18n="menu.leaderboard"></span></button>
      <button data-nav class="btn" data-action="settings"><span data-i18n="menu.settings"></span></button>
    </nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div><small data-i18n="credits.fonts"></small></footer>
</section>

<section class="screen screen-lobby screen-modal" data-screen="lobby">
  <div class="modal modal-wide modal-lobby">
    <div class="lobby-head">
      <h2 class="modal-title" data-i18n="lobby.title"></h2>
      <span class="lobby-mode-pill" data-i18n="lobby.modeBadge"></span>
    </div>
    <div class="lobby-grid">
      <div class="lobby-panel">
        <h3 data-i18n="lobby.rooms"></h3>
        <ul class="room-list"></ul>
      </div>
      <div class="lobby-panel">
        <h3 data-i18n="lobby.create"></h3>
        <div class="lobby-form">
          <label class="lobby-field">
            <span data-i18n="lobby.roomName"></span>
            <input data-nav type="text" class="lobby-room-input" maxlength="24" autocomplete="off" data-i18n-placeholder="lobby.roomNamePlaceholder" />
          </label>
          <div class="lobby-field">
            <span data-i18n="lobby.role"></span>
            <div class="seg" data-lobby-role>
              <button data-nav type="button" data-value="survivor" data-i18n="lobby.role.survivor"></button>
              <button data-nav type="button" data-value="tagger" data-i18n="lobby.role.tagger"></button>
            </div>
          </div>
          <div class="lobby-field">
            <span data-i18n="lobby.bots"></span>
            <div class="seg" data-lobby-bots>
              <button data-nav type="button" data-value="2">2명</button>
              <button data-nav type="button" data-value="3">3명</button>
              <button data-nav type="button" data-value="4">4명</button>
            </div>
          </div>
          <div class="lobby-mic-row">
            <button data-nav type="button" class="btn btn-small" data-action="test-mic"><span>${ICON.mic} <em data-i18n="lobby.micBtn"></em></span></button>
            <div class="lobby-mic-info">
              <span class="lobby-mic-state" data-i18n="lobby.micOff"></span>
              <div class="lobby-mic-meter"><i></i></div>
            </div>
          </div>
          <button data-nav type="button" class="btn btn-primary" data-action="create-room"><span data-i18n="lobby.enter"></span></button>
        </div>
      </div>
    </div>
    <nav class="menu menu-row"><button data-nav class="btn" data-action="back"><span data-i18n="menu.back"></span></button></nav>
  </div>
</section>

<section class="screen screen-hud" data-screen="hud">
  <div class="hurt-vignette"></div>
  <div class="jumpscare-flash" aria-hidden="true"><div class="jumpscare-text"></div></div>
  <div class="cctv-overlay" aria-hidden="true">
    <div class="cctv-top"><span class="cctv-rec">REC ●</span><span data-i18n="hud.vision.active"></span><b data-slot="cctvTarget"></b></div>
  </div>
  <div class="reticle" aria-hidden="true"></div>
  <div class="popups"></div>

  <div class="hud-top-left">
    <div class="hud-panel hud-objective"><span class="hud-ward-icon">${ICON.ward}</span><b data-slot="objective"></b></div>
    <div class="hud-subrow">
      <div class="hud-score"><span data-i18n="hud.score"></span><b data-slot="score"></b></div>
      <div class="hud-alive" data-slot="alive"></div>
    </div>
  </div>

  <div class="hud-top-center">
    <div class="hud-clock"><b data-slot="clock"></b></div>
    <div class="hud-compass"><span class="hud-compass-arrow">${ICON.arrow}</span><b data-slot="distance"></b></div>
    <div class="hud-silence" data-i18n="hud.silence"></div>
  </div>

  <div class="hud-top-right">
    <div class="hud-meters">
      <div class="hud-meter meter-battery"><span data-i18n="hud.battery"></span><div><i></i></div></div>
      <div class="hud-meter meter-stamina"><span data-i18n="hud.stamina"></span><div><i></i></div></div>
      <div class="hud-meter meter-noise"><span>${ICON.mic} <em data-slot="micState"></em></span><div><i></i></div></div>
      <div class="hud-vision-pill">${ICON.eye}<b data-slot="vision"></b></div>
    </div>
    <button class="hud-pause pc-transparent" data-action="pause" data-i18n-label="touch.pause">${ICON.pause}</button>
  </div>

  <div class="hud-hide-badge" data-i18n="hud.hide"></div>
  <div class="hud-prompt"></div>
  <div class="banner"></div>
  <div class="fake-sponsor" aria-live="polite"></div>
  <div class="hint"><span></span></div>

  <div class="chat-box pc-transparent">
    <ul class="chat-log"></ul>
    <div class="chat-controls">
      <button type="button" class="chat-toggle" data-action="toggle-chat">${ICON.chat} <span data-i18n="hud.chat.toggle"></span></button>
      <form class="chat-form">
        <input type="text" class="chat-input" maxlength="80" autocomplete="off" data-i18n-placeholder="hud.chat.placeholder" />
      </form>
    </div>
  </div>

  <div class="hud-pc-keys pc-transparent" data-i18n="hud.controls.pc"></div>

  <div class="cinema-bars" aria-hidden="true"></div>
  <div class="cinema-sub">
    <div class="cinema-sub-title"></div>
    <div class="cinema-sub-line"></div>
  </div>

  <div class="touch">
    <div class="touch-stick"><i></i></div>
    <button class="touch-btn touch-interact" data-touch="interact"><span data-i18n="touch.interact"></span></button>
    <button class="touch-btn touch-sprint" data-touch="sprint"><span data-i18n="touch.sprint"></span></button>
    <button class="touch-btn touch-flash" data-touch="flashlight"><span data-i18n="touch.flashlight"></span></button>
    <button class="touch-btn touch-vision" data-touch="vision"><span data-i18n="touch.vision"></span></button>
    <button class="touch-btn touch-breath" data-touch="breath"><span data-i18n="touch.breath"></span></button>
  </div>
</section>

<section class="screen screen-pause screen-modal" data-screen="pause">
  <div class="modal">
    <h2 class="modal-title" data-i18n="pause.title"></h2>
    <nav class="menu">
      <button data-nav class="btn btn-primary" data-action="resume"><span data-i18n="menu.continue"></span></button>
      <button data-nav class="btn" data-action="restart"><span data-i18n="menu.restart"></span></button>
      <button data-nav class="btn" data-action="settings"><span data-i18n="menu.settings"></span></button>
      <button data-nav class="btn" data-action="quit"><span data-i18n="menu.quit"></span></button>
    </nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-settings screen-modal" data-screen="settings">
  <div class="modal modal-wide">
    <h2 class="modal-title" data-i18n="settings.title"></h2>
    <div class="settings-grid">
      <fieldset><legend data-i18n="settings.audio"></legend>
        ${range('musicVolume', 'settings.music', 0, 1, 0.05)}
        ${range('sfxVolume', 'settings.sfx', 0, 1, 0.05)}
        ${toggle('muted', 'settings.mute')}
        ${toggle('micEnabled', 'settings.mic')}
      </fieldset>
      <fieldset><legend data-i18n="settings.controls"></legend>
        ${range('sensitivity', 'settings.sensitivity', 0.2, 3, 0.1)}
        ${toggle('invertY', 'settings.invertY')}
      </fieldset>
      <fieldset><legend data-i18n="settings.display"></legend>
        <div class="row"><span data-i18n="settings.quality"></span><div class="seg" data-setting="quality">
          <button data-nav data-value="low" data-i18n="settings.quality.low"></button><button data-nav data-value="medium" data-i18n="settings.quality.medium"></button><button data-nav data-value="high" data-i18n="settings.quality.high"></button>
        </div></div>
        ${toggle('reducedMotion', 'settings.reducedMotion')}
      </fieldset>
    </div>
    <nav class="menu menu-row"><button data-nav class="btn" data-action="back"><span data-i18n="menu.back"></span></button></nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-leaderboard screen-modal" data-screen="leaderboard">
  <div class="modal">
    <h2 class="modal-title" data-i18n="leaderboard.title"></h2>
    <div class="seg board-tabs">
      <button data-nav type="button" data-board-tab="online" aria-pressed="true" data-i18n="leaderboard.tab.online"></button>
      <button data-nav type="button" data-board-tab="local" aria-pressed="false" data-i18n="leaderboard.tab.local"></button>
    </div>
    <p class="board-status is-hidden"></p>
    <div class="board-head"><b>#</b><span></span><span data-i18n="leaderboard.time"></span><em data-i18n="leaderboard.score"></em></div>
    <ol class="board"></ol>
    <nav class="menu menu-row"><button data-nav class="btn" data-action="back"><span data-i18n="menu.back"></span></button></nav>
  </div>
  <footer class="bottom-bar"><div class="prompts"></div></footer>
</section>

<section class="screen screen-results screen-modal" data-screen="results">
  <div class="modal modal-results">
    <div class="results-stars">${`<span class="star">${ICON.star}</span>`.repeat(3)}</div>
    <h2 class="results-title modal-title"></h2>
    <div class="results-best" data-i18n="results.newBest"></div>
    <dl class="results-table">
      <div><dt class="r-metric-label" data-i18n="results.generators"></dt><dd class="r-metric-val"></dd></div>
      <div><dt data-i18n="results.time"></dt><dd class="r-time"></dd></div>
      <div class="r-bonus"><dt data-i18n="results.stealthBonus"></dt><dd class="r-stealth"></dd></div>
      <div class="r-bonus"><dt data-i18n="results.escapeBonus"></dt><dd class="r-escape"></dd></div>
      <div class="r-total-row"><dt data-i18n="results.total"></dt><dd class="r-total"></dd></div>
    </dl>
    <div class="results-save">
      <input data-nav class="results-name" type="text" maxlength="16" autocomplete="off" spellcheck="false" data-i18n-placeholder="results.name" />
      <button data-nav class="btn btn-small" data-action="save-score"><span data-i18n="results.save"></span></button>
      <span class="results-saved" data-i18n="results.saved"></span>
      <span class="results-rank"></span>
    </div>
    <div class="results-online is-hidden">
      <span class="results-online-msg"></span>
      <button data-nav class="btn btn-small results-online-retry is-hidden" data-action="retry-online"><span data-i18n="leaderboard.retry"></span></button>
    </div>
    <nav class="menu menu-row">
      <button data-nav class="btn btn-primary" data-action="restart"><span data-i18n="results.retry"></span></button>
      <button data-nav class="btn" data-action="quit"><span data-i18n="results.title"></span></button>
    </nav>
  </div>
</section>`
  }
}
