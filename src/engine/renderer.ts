import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import type { Quality } from './save'

type Preset = {
  pixelRatio: number
  shadows: boolean
  shadowMap: number
  post: boolean
  bloom: boolean
  antialias: boolean
}

export const QUALITY_PRESETS: Record<Quality, Preset> = {
  low: { pixelRatio: 1, shadows: false, shadowMap: 512, post: false, bloom: false, antialias: false },
  medium: { pixelRatio: 1.25, shadows: true, shadowMap: 1024, post: true, bloom: false, antialias: true },
  high: { pixelRatio: 1.75, shadows: true, shadowMap: 1024, post: true, bloom: true, antialias: true },
}

export function suggestQuality(): Quality {
  const coarse = matchMedia('(pointer: coarse)').matches
  const cores = navigator.hardwareConcurrency ?? 4
  if (coarse || cores <= 4) return 'medium'
  return 'high'
}

/**
 * Per-pixel HDR NaN / Infinity sanitize pass.
 * Runs IMMEDIATELY after RenderPass and BEFORE UnrealBloomPass / MotionBlur / ColorGrade
 * so non-finite HDR texels can never spread into camera-dependent black rectangles.
 */
const SanitizeHDRShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    float cleanChannel(float c) {
      // NaN fails self-equality; Inf exceeds a finite HDR ceiling.
      bool bad = !(c == c) || abs(c) > 65000.0;
      return bad ? 0.0 : clamp(c, 0.0, 12.0);
    }
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(
        cleanChannel(texel.r),
        cleanChannel(texel.g),
        cleanChannel(texel.b),
        clamp((!(texel.a == texel.a)) ? 1.0 : texel.a, 0.0, 1.0)
      );
    }
  `,
}

/**
 * Clinical Horror Post-Processing Shader:
 * - Directional camera-velocity Motion Blur
 * - Cold Teal-Obsidian + Arterial Crimson Filmic Color Grading
 * - Organic subtle film grain + fear/blood vignette + CCTV Vision-Peek green scanline tint
 * All math strictly domain-guarded (ascending smoothstep, positive pow bases, clamped weights).
 */
const HorrorPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uMotionVel: { value: new THREE.Vector2(0, 0) },
    uFear: { value: 0 },
    uBlood: { value: 0 },
    uVisionMode: { value: 0 },
    uReducedMotion: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uMotionVel;
    uniform float uFear;
    uniform float uBlood;
    uniform float uVisionMode;
    uniform float uReducedMotion;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 vel = uMotionVel * (1.0 - clamp(uReducedMotion, 0.0, 1.0));
      float speed = length(vel);

      // 5-tap directional motion blur during frantic turns & sprints
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (speed > 0.0005) {
        vec2 stepUv = clamp(vel, vec2(-0.028), vec2(0.028)) * 0.28;
        vec3 acc = col * 0.34;
        acc += texture2D(tDiffuse, clamp(vUv - stepUv * 1.0, 0.001, 0.999)).rgb * 0.24;
        acc += texture2D(tDiffuse, clamp(vUv - stepUv * 2.0, 0.001, 0.999)).rgb * 0.18;
        acc += texture2D(tDiffuse, clamp(vUv + stepUv * 1.0, 0.001, 0.999)).rgb * 0.14;
        acc += texture2D(tDiffuse, clamp(vUv + stepUv * 2.0, 0.001, 0.999)).rgb * 0.10;
        col = acc;
      }

      // Subtle chromatic edge split when stalker terror spikes
      float chroma = clamp(uFear * 0.0045 + uVisionMode * 0.003, 0.0, 0.007) * (1.0 - clamp(uReducedMotion, 0.0, 1.0));
      if (chroma > 0.0004) {
        vec2 dir = (vUv - 0.5) * chroma;
        col.r = texture2D(tDiffuse, clamp(vUv + dir, 0.001, 0.999)).r;
        col.b = texture2D(tDiffuse, clamp(vUv - dir, 0.001, 0.999)).b;
      }

      // Clinical horror color grade: cold desaturated shadows, teal midtones, arterial red accent
      float luma = dot(max(col, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      vec3 desat = mix(vec3(luma), col, 0.74);
      vec3 shadowTint = vec3(0.84, 0.96, 1.04);
      vec3 highTint = vec3(1.05, 0.99, 0.93);
      float hiMask = smoothstep(0.18, 0.85, clamp(luma, 0.0, 1.0));
      col = desat * mix(shadowTint, highTint, hiMask);
      // Slight contrast S-curve in safe nonnegative domain
      col = pow(max(col, vec3(0.0)), vec3(1.06));

      // CCTV Vision-Peeking Terminal night-vision green scanlines
      if (uVisionMode > 0.01) {
        float scan = 0.86 + 0.14 * sin(vUv.y * 420.0 + uTime * 18.0);
        vec3 cctv = vec3(luma * 0.32, luma * 1.15 + 0.03, luma * 0.45) * scan;
        col = mix(col, cctv, clamp(uVisionMode, 0.0, 1.0));
      }

      // Organic analog film grain
      float grain = (hash12(vUv * 512.0 + fract(uTime * 13.37)) - 0.5) * (0.018 + uFear * 0.035 + uVisionMode * 0.05);
      col = max(col + vec3(grain), vec3(0.0));

      // Claustrophobic flashlight/dread vignette + crimson gore/capture edge flash
      float dist = length((vUv - 0.5) * vec2(1.22, 1.0));
      float vig = 1.0 - smoothstep(0.42, 0.98, dist) * (0.34 + clamp(uFear, 0.0, 1.0) * 0.38);
      col *= clamp(vig, 0.2, 1.0);
      float bloodEdge = smoothstep(0.28, 0.86, dist) * clamp(uBlood, 0.0, 1.0);
      col = mix(col, vec3(0.45, 0.02, 0.04), bloodEdge * 0.78);

      gl_FragColor = vec4(clamp(col, 0.0, 12.0), 1.0);
    }
  `,
}

export type PostState = {
  time: number
  motionX: number
  motionY: number
  fear: number
  blood: number
  visionMode: number
  reducedMotion: boolean
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer
  private composer?: EffectComposer
  private sanitizePass?: ShaderPass
  private bloom?: UnrealBloomPass
  private horrorPass?: ShaderPass
  private preset: Preset
  private scene?: THREE.Scene
  private camera?: THREE.PerspectiveCamera
  readonly isSoftwareGpu: boolean

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.preset = QUALITY_PRESETS[quality]
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: this.preset.antialias, powerPreference: 'high-performance' })
    this.gl.outputColorSpace = THREE.SRGBColorSpace
    this.gl.toneMapping = THREE.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.32
    this.gl.shadowMap.type = THREE.PCFShadowMap
    const rawGl = this.gl.getContext()
    const dbg = rawGl.getExtension('WEBGL_debug_renderer_info')
    const gpuName = dbg ? String(rawGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : ''
    this.isSoftwareGpu = /llvmpipe|swiftshader|software/i.test(gpuName)
    this.applyQuality(quality)
    window.addEventListener('resize', () => this.resize())
  }

  get shadowMapSize(): number {
    return this.isSoftwareGpu ? 512 : this.preset.shadowMap
  }

  applyQuality(quality: Quality): void {
    this.preset = QUALITY_PRESETS[quality]
    this.gl.shadowMap.enabled = this.preset.shadows
    const maxDpr = this.isSoftwareGpu ? 0.75 : this.preset.pixelRatio
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr))
    this.bloom?.dispose()
    this.composer?.dispose()
    this.composer = undefined
    this.sanitizePass = undefined
    this.bloom = undefined
    this.horrorPass = undefined
    this.resize()
  }

  private ensureComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera): EffectComposer | undefined {
    if (!this.preset.post) return undefined
    if (this.composer && this.scene === scene && this.camera === camera) return this.composer
    this.scene = scene
    this.camera = camera
    const size = this.gl.getSize(new THREE.Vector2())
    this.composer = new EffectComposer(this.gl)
    // 1. Scene render
    this.composer.addPass(new RenderPass(scene, camera))
    // 2. Mandatory per-pixel HDR NaN/Inf sanitize pass BEFORE bloom or any neighbor read!
    this.sanitizePass = new ShaderPass(SanitizeHDRShader)
    this.composer.addPass(this.sanitizePass)
    // 3. Restrained clinical bloom at half resolution for high preset on hardware GPUs
    if (this.preset.bloom && !this.isSoftwareGpu) {
      const half = new THREE.Vector2(Math.max(1, Math.floor(size.x * 0.5)), Math.max(1, Math.floor(size.y * 0.5)))
      this.bloom = new UnrealBloomPass(half, 0.36, 0.32, 1.15)
      this.composer.addPass(this.bloom)
    }
    // 4. Directional Motion Blur + Filmic Horror Color Grade + CCTV Vision Overlay
    this.horrorPass = new ShaderPass(HorrorPostShader)
    this.composer.addPass(this.horrorPass)
    // 5. Output tone-mapping + sRGB
    this.composer.addPass(new OutputPass())
    this.composer.setSize(size.x, size.y)
    return this.composer
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    this.gl.setSize(w, h, false)
    this.composer?.setSize(w, h)
    if (this.camera) {
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, post?: PostState): void {
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    if (Math.abs(camera.aspect - w / h) > 1e-3) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const composer = this.ensureComposer(scene, camera)
    if (composer && this.horrorPass && post) {
      const u = this.horrorPass.uniforms
      u.uTime.value = post.time
      ;(u.uMotionVel.value as THREE.Vector2).set(post.motionX, post.motionY)
      u.uFear.value = post.fear
      u.uBlood.value = post.blood
      u.uVisionMode.value = post.visionMode
      u.uReducedMotion.value = post.reducedMotion ? 1 : 0
      composer.render()
    } else if (composer) {
      composer.render()
    } else {
      this.gl.render(scene, camera)
    }
  }
}
