/**
 * Custom Web Audio horror mixer using registered AI-generated BGM and SFX buffers.
 * Supports:
 * - Looping horror BGM via startMusic()/stopMusic() with live escape-climax tempo acceleration
 * - Looping abandoned hospital ambience that abruptly cuts to total dead silence before stalker attacks
 * - Stereo-panned 3D directional SFX cues (footsteps, behind-wall breathing, doorknob turns, jumpscares, gore, melting, car escape)
 */
export type Sfx =
  | 'ui'
  | 'flashlight'
  | 'footsteps_wet'
  | 'monster_breath'
  | 'door_handle'
  | 'jumpscare'
  | 'bisect_gore'
  | 'monster_melt'
  | 'car_escape'
  | 'generator'

export class Audio {
  readonly ctx: AudioContext
  private readonly master: GainNode
  private readonly musicBus: GainNode
  private readonly ambienceBus: GainNode
  private readonly sfxBus: GainNode
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly cueUrls = new Map<string, string>()

  private musicSource: AudioBufferSourceNode | null = null
  private ambienceSource: AudioBufferSourceNode | null = null
  private musicBuffer: AudioBuffer | null = null
  private ambienceBuffer: AudioBuffer | null = null
  private musicWantPlaying = false
  private ambienceWantPlaying = false

  private musicVolume = 0.72
  private sfxVolume = 0.85
  private muted = false
  private silenceDrop = false
  private musicRate = 1.0
  private musicGainScale = 0.28

  constructor() {
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.musicBus = this.ctx.createGain()
    this.ambienceBus = this.ctx.createGain()
    this.sfxBus = this.ctx.createGain()
    this.musicBus.connect(this.master)
    this.ambienceBus.connect(this.master)
    this.sfxBus.connect(this.master)
    this.master.connect(this.ctx.destination)
    this.syncGains(0.01)
  }

  unlock(): void {
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        if (this.musicWantPlaying && !this.musicSource && this.musicBuffer) this.spawnMusic()
        if (this.ambienceWantPlaying && !this.ambienceSource && this.ambienceBuffer) this.spawnAmbience()
      })
    }
  }

  /** Volumes in 0..1. */
  setVolumes(music: number, sfx: number, muted = false): void {
    this.musicVolume = music
    this.sfxVolume = sfx
    this.muted = muted
    this.syncGains(0.05)
  }

  private syncGains(tau: number): void {
    const t = this.ctx.currentTime
    const mGain = this.muted || this.silenceDrop ? 0.0001 : Math.max(0.0001, this.musicVolume * this.musicGainScale)
    const aGain = this.muted || this.silenceDrop ? 0.0001 : Math.max(0.0001, this.sfxVolume * 0.42)
    const sGain = this.muted ? 0.0001 : Math.max(0.0001, this.sfxVolume * 0.92)
    this.musicBus.gain.setTargetAtTime(mGain, t, tau)
    this.ambienceBus.gain.setTargetAtTime(aGain, t, tau)
    this.sfxBus.gain.setTargetAtTime(sGain, t, tau)
  }

  async load(url: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(url)
    if (cached) return cached
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Audio HTTP ${res.status}: ${url}`)
    const data = await res.arrayBuffer()
    const buffer = await this.ctx.decodeAudioData(data)
    this.buffers.set(url, buffer)
    return buffer
  }

  registerCue(name: Sfx | 'bgm' | 'ambience', url: string): void {
    this.cueUrls.set(name, url)
  }

  async preloadCue(name: Sfx | 'bgm' | 'ambience', url: string): Promise<AudioBuffer | null> {
    this.cueUrls.set(name, url)
    try {
      const buf = await this.load(url)
      if (name === 'bgm') {
        this.musicBuffer = buf
        if (this.musicWantPlaying && !this.musicSource && this.ctx.state === 'running') this.spawnMusic()
      } else if (name === 'ambience') {
        this.ambienceBuffer = buf
        if (this.ambienceWantPlaying && !this.ambienceSource && this.ctx.state === 'running') this.spawnAmbience()
      }
      return buf
    } catch {
      return null
    }
  }

  playBuffer(buffer: AudioBuffer, bus: 'music' | 'sfx' = 'sfx', loop = false, gain = 1, pan = 0, rate = 1): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    src.loop = loop
    src.playbackRate.value = Math.max(0.5, Math.min(2.2, rate))
    const g = this.ctx.createGain()
    g.gain.value = Math.max(0, Math.min(2, gain))
    const target = bus === 'music' ? this.musicBus : this.sfxBus
    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const panner = this.ctx.createStereoPanner()
      panner.pan.value = Math.max(-1, Math.min(1, pan))
      src.connect(g).connect(panner).connect(target)
    } else {
      src.connect(g).connect(target)
    }
    src.start()
    return src
  }

  play(name: Sfx, opts: { volume?: number; pan?: number; rate?: number } = {}): AudioBufferSourceNode | null {
    if (this.ctx.state !== 'running' || this.muted) return null
    const url = this.cueUrls.get(name)
    if (!url) return null
    const buf = this.buffers.get(url)
    if (!buf) {
      void this.preloadCue(name, url)
      return null
    }
    return this.playBuffer(buf, 'sfx', false, opts.volume ?? 1, opts.pan ?? 0, opts.rate ?? 1)
  }

  /** Weaponize silence: cuts ambience + music abruptly to near-zero right before the stalker strikes. */
  setSilenceDrop(active: boolean): void {
    if (this.silenceDrop === active) return
    this.silenceDrop = active
    this.syncGains(active ? 0.025 : 0.25)
  }

  /** Smoothly adjusts BGM tension intensity (0..1) and tempo rate (1.0 normal -> 1.55 climax chase). */
  setMusicDynamics(intensity: number, rate: number): void {
    const clampedIntensity = Math.max(0, Math.min(1, intensity))
    const clampedRate = Math.max(0.85, Math.min(1.68, rate))
    this.musicGainScale = 0.14 + clampedIntensity * 0.62
    this.musicRate = clampedRate
    if (this.musicSource) {
      this.musicSource.playbackRate.setTargetAtTime(clampedRate, this.ctx.currentTime, 0.18)
    }
    this.syncGains(0.14)
  }

  private spawnMusic(): void {
    if (this.musicSource || !this.musicBuffer) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.musicBuffer
    src.loop = true
    src.playbackRate.value = this.musicRate
    src.connect(this.musicBus)
    src.start()
    src.onended = () => {
      if (this.musicSource === src) this.musicSource = null
    }
    this.musicSource = src
  }

  private spawnAmbience(): void {
    if (this.ambienceSource || !this.ambienceBuffer) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.ambienceBuffer
    src.loop = true
    src.connect(this.ambienceBus)
    src.start()
    src.onended = () => {
      if (this.ambienceSource === src) this.ambienceSource = null
    }
    this.ambienceSource = src
  }

  startMusic(): void {
    this.musicWantPlaying = true
    this.ambienceWantPlaying = true
    if (this.ctx.state !== 'running') return
    if (!this.musicSource && this.musicBuffer) this.spawnMusic()
    if (!this.ambienceSource && this.ambienceBuffer) this.spawnAmbience()
  }

  stopMusic(): void {
    this.musicWantPlaying = false
    this.ambienceWantPlaying = false
    this.silenceDrop = false
    if (this.musicSource) {
      try { this.musicSource.stop() } catch { /* ignore */ }
      this.musicSource.disconnect()
      this.musicSource = null
    }
    if (this.ambienceSource) {
      try { this.ambienceSource.stop() } catch { /* ignore */ }
      this.ambienceSource.disconnect()
      this.ambienceSource = null
    }
  }
}
