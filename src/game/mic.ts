/**
 * Browser Microphone Noise Sensor for Ward Zero: Silence.
 * Uses navigator.mediaDevices.getUserMedia({ audio: true }) + Web Audio AnalyserNode
 * to detect real player voice/breathing noise so the AI Stalker hunts loud players.
 * Fails gracefully to Breath-Hold stealth mode when mic is denied or unavailable.
 */
export class MicSensor {
  enabled = false
  available = false
  /** Normalized live noise level in [0, 1]. */
  level = 0
  /** True when noise exceeds the monster's acute hearing threshold. */
  loud = false
  statusText = ''

  get mediaStream(): MediaStream | null { return this.stream }

  private stream: MediaStream | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private analyser: AnalyserNode | null = null
  private samples: Float32Array<ArrayBuffer> | null = null
  private smoothed = 0

  async enable(ctx: AudioContext): Promise<boolean> {
    if (this.enabled && this.analyser) return true
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.available = false
      this.statusText = '미지원 환경 (숨 참기 모드)'
      return false
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      })
      this.source = ctx.createMediaStreamSource(this.stream)
      this.analyser = ctx.createAnalyser()
      this.analyser.fftSize = 512
      this.analyser.smoothingTimeConstant = 0.65
      this.source.connect(this.analyser)
      this.samples = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4))
      this.enabled = true
      this.available = true
      this.statusText = '마이크 감지 활성화'
      return true
    } catch {
      this.disable()
      this.available = false
      this.statusText = '권한 미허용 (숨 참기 모드)'
      return false
    }
  }

  disable(): void {
    this.enabled = false
    this.level = 0
    this.loud = false
    this.smoothed = 0
    try {
      this.source?.disconnect()
      this.analyser?.disconnect()
      this.stream?.getTracks().forEach(t => t.stop())
    } catch { /* ignore */ }
    this.source = null
    this.analyser = null
    this.stream = null
    this.samples = null
  }

  /**
   * Sample microphone + movement noise into one unified [0, 1] acoustic signature.
   * When holding breath while hiding, breathing noise drops to 0 unless the real mic spikes!
   */
  sample(movementSpeed: number, sprinting: boolean, holdingBreath: boolean, silenceDrop: boolean): number {
    let micLevel = 0
    if (this.enabled && this.analyser && this.samples) {
      this.analyser.getFloatTimeDomainData(this.samples)
      let sum = 0
      for (let i = 0; i < this.samples.length; i += 1) {
        const s = this.samples[i]
        sum += s * s
      }
      const rms = Math.sqrt(sum / this.samples.length)
      // Calibrated for quiet room (~0.01) vs whispering (~0.04) vs speaking/gasp (>0.09).
      micLevel = Math.min(1, Math.max(0, (rms - 0.015) * 8.5))
    }

    const stepNoise = movementSpeed > 0.25 ? (sprinting ? 0.82 : 0.34) : 0
    // In dead silence, even ragged breathing produces faint noise unless the player holds breath!
    const breathNoise = holdingBreath ? 0 : (silenceDrop ? 0.24 : 0.06)
    const raw = Math.min(1, Math.max(micLevel, stepNoise + breathNoise))
    this.smoothed = this.smoothed * 0.78 + raw * 0.22
    this.level = this.smoothed
    this.loud = this.level > (silenceDrop ? 0.36 : 0.58)
    return this.level
  }
}
