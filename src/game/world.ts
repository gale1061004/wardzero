import * as THREE from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Physics } from '../engine/physics'
import { buildNocturnalHdri, createHospitalMaterials, type HospitalMaterialSet } from './materials'

export type WallBox = { x: number; z: number; w: number; d: number; h?: number; blood?: boolean }

export type GeneratorNode = {
  id: string
  pos: THREE.Vector3
  lit: boolean
  root: THREE.Group
  standIn: THREE.Object3D
  beaconCone: THREE.Mesh
  indicator: THREE.Mesh
}

export type HidingSpot = {
  id: string
  kind: 'locker' | 'door'
  /** Where the player stands/interacts to enter. */
  interactPos: THREE.Vector3
  /** Where the player is tucked inside while hiding. */
  insidePos: THREE.Vector3
  /** Look yaw while peeking out from inside. */
  peekYaw: number
  /** Where the Stalker lingers outside while slowly turning the doorknob! */
  outsideStalkPos: THREE.Vector3
  /** Animated brass door handle pivot (present on door & locker spots). */
  handlePivot: THREE.Object3D
  doorPivot?: THREE.Object3D
  handleTurnPhase: number
}

export type PickupNode = {
  id: string
  kind: 'battery' | 'vision'
  pos: THREE.Vector3
  taken: boolean
  root: THREE.Group
  standIn: THREE.Object3D
}

export type FlickerLight = {
  light?: THREE.PointLight
  tube: THREE.Mesh
  cone: THREE.Mesh
  baseIntensity: number
  phase: number
  inNursesStation?: boolean
}

export type PropModelSet = {
  generator?: GLTF
  escape_van?: GLTF
  vision_device?: GLTF
  hospital_bed?: GLTF
}

/** Deterministic PRNG for repeatable horror world layout. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Pure hospital architecture layout (exported for unit tests verifying unobstructed spawn,
 * generator reachability, and AI waypoint validity).
 */
export const HOSPITAL_WALLS: WallBox[] = [
  // Outer Hospital Perimeter (Interior covers x in [-16, 16], z in [-16, 16], ceiling y = 4.0)
  { x: -16.25, z: 0, w: 0.5, d: 33, blood: true }, // West outer wall
  { x: 16.25, z: 0, w: 0.5, d: 33 }, // East outer wall
  { x: 0, z: 16.25, w: 33, d: 0.5 }, // South outer wall
  // North outer wall with wide 4.4m Courtyard Exit Doorway at x in [-2.2, 2.2], z = -16
  { x: -9.1, z: -16, w: 13.8, d: 0.5, blood: true },
  { x: 9.1, z: -16, w: 13.8, d: 0.5 },

  // Main Spine Corridor West Partition (x = -4.5) with wide doorways into West Ward, Nurses' Station & South Wing
  { x: -4.5, z: -13.5, w: 0.4, d: 5.0, blood: true }, // gap at z in [-11, -7.2] -> West Isolation Ward
  { x: -4.5, z: -5.4, w: 0.4, d: 3.6 }, // gap at z in [-3.6, 0.2] -> Nurses' Station Safe Zone!
  { x: -4.5, z: 3.6, w: 0.4, d: 6.8 }, // gap at z in [7.0, 11.4] -> South-West Lobby

  // Main Spine Corridor East Partition (x = 4.5) with wide doorways into Morgue/Surgery & SE Electrical
  { x: 4.5, z: -13.5, w: 0.4, d: 5.0 }, // gap at z in [-11, -7.2] -> East Morgue/Surgery
  { x: 4.5, z: -2.2, w: 0.4, d: 10.0, blood: true }, // gap at z in [2.8, 6.8] -> East Treatment Room
  { x: 4.5, z: 10.6, w: 0.4, d: 7.6 }, // gap at z in [14.4.. blocked at 16] -> open via z=2.8..6.8

  // Horizontal wing dividers
  { x: -10.5, z: -5.6, w: 11.6, d: 0.4 }, // Separates West Isolation Ward (North) from Nurses' Station (Center)
  { x: -10.5, z: 5.6, w: 11.6, d: 0.4 }, // Separates Nurses' Station from SW Waiting Room
  { x: 10.5, z: -5.2, w: 11.6, d: 0.4, blood: true }, // Separates NE Operating Room from East Treatment
  { x: 10.5, z: 6.8, w: 11.6, d: 0.4 }, // Separates East Treatment from SE Generator Room (gap at x=5.5..8.5? Wait let's leave doorway!)
]

// Patch the SE Generator divider to have a clean doorway at x in [5.4, 8.8] so Generator #3 is freely accessible!
HOSPITAL_WALLS[HOSPITAL_WALLS.length - 1] = { x: 12.6, z: 6.8, w: 7.2, d: 0.4 }

/** Navigable hospital corridor & room waypoints for AI Stalkers and Survivor bots. */
export const HOSPITAL_WAYPOINTS: Array<{ x: number; z: number }> = [
  { x: 0, z: 11.5 }, // 0: South Spine Entrance
  { x: 0, z: 4.5 },  // 1: Mid-South Spine
  { x: 0, z: -2.0 }, // 2: Center Spine (outside Nurses' Station)
  { x: 0, z: -9.0 }, // 3: North Spine
  { x: 0, z: -14.2 }, // 4: Courtyard Threshold
  { x: -9.5, z: -1.8 }, // 5: Nurses' Station
  { x: -10.5, z: -10.2 }, // 6: West Isolation Ward
  { x: 10.5, z: -9.8 }, // 7: NE Operating & Morgue
  { x: 10.2, z: 1.5 }, // 8: East Treatment Room
  { x: 10.8, z: 11.2 }, // 9: SE Generator Alcove
  { x: -10.2, z: 11.2 }, // 10: SW Waiting Room
  { x: 0, z: -20.0 }, // 11: Rainy North Courtyard
]

/** Pure AABB walkability check used by AI navigation and unit tests. */
export function isWalkable(x: number, z: number, margin = 0.48, fenceOpen = false): boolean {
  if (x < -15.4 || x > 15.4 || z > 15.4) return false
  if (z < (fenceOpen ? -27.0 : -23.7)) return false
  for (const w of HOSPITAL_WALLS) {
    const hw = w.w * 0.5 + margin
    const hd = w.d * 0.5 + margin
    if (Math.abs(x - w.x) < hw && Math.abs(z - w.z) < hd) return false
  }
  return true
}

/**
 * Custom soft volumetric light cone shader with smooth Fresnel edge falloff.
 * Strictly domain-guarded so no NaN/Inf texels ever enter the HDR buffer.
 */
function createVolumetricCone(height: number, radius: number, color: string, opacity = 0.2): THREE.Mesh {
  const geo = new THREE.ConeGeometry(radius, height, 24, 1, true)
  geo.translate(0, -height * 0.5, 0)
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float vertical = smoothstep(0.0, 0.85, clamp(vUv.y, 0.0, 1.0));
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float edge = pow(clamp(ndv, 0.0, 1.0), 1.65);
        float alpha = clamp(vertical * edge * uOpacity, 0.0, 0.55);
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 3
  return mesh
}

function createKoreanSignCanvas(text: string, bg: string, fg: string, glowColor?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 160
  const ctx = c.getContext('2d')!
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.strokeStyle = fg
  ctx.lineWidth = 8
  ctx.strokeRect(10, 10, c.width - 20, c.height - 20)
  ctx.fillStyle = fg
  if (glowColor) {
    ctx.shadowColor = glowColor
    ctx.shadowBlur = 18
  }
  ctx.font = '900 62px "ManusCC0", "Noto Sans CJK KR", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, c.width * 0.5, c.height * 0.52)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function fitGltfProp(scene: THREE.Object3D, targetHeight: number): THREE.Group {
  const clone = scene.clone(true)
  clone.position.set(0, 0, 0)
  clone.rotation.set(0, 0, 0)
  clone.scale.set(1, 1, 1)
  clone.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(clone)
  const size = box.getSize(new THREE.Vector3())
  const s = targetHeight / Math.max(0.01, size.y)
  clone.scale.setScalar(s)
  clone.updateMatrixWorld(true)
  const b2 = new THREE.Box3().setFromObject(clone)
  const c2 = b2.getCenter(new THREE.Vector3())
  clone.position.set(-c2.x, -b2.min.y, -c2.z)
  clone.traverse(o => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
      if (m.material instanceof THREE.MeshStandardMaterial) {
        m.material.envMapIntensity = Math.min(m.material.envMapIntensity ?? 1, 0.7)
      }
    }
  })
  const holder = new THREE.Group()
  holder.add(clone)
  return holder
}

export class HospitalWorld {
  readonly scene = new THREE.Scene()
  readonly mats: HospitalMaterialSet
  readonly spawn = new THREE.Vector3(0, 0, 12.2)
  readonly fencePos = new THREE.Vector3(0, 0, -24.4)
  readonly generators: GeneratorNode[] = []
  readonly hidingSpots: HidingSpot[] = []
  readonly pickups: PickupNode[] = []
  readonly flickerLights: FlickerLight[] = []
  readonly bedAnchors: Array<{ root: THREE.Group; standIn: THREE.Object3D }> = []

  readonly vanAnchor = new THREE.Group()
  private vanStandIn!: THREE.Object3D
  private fenceBeacon!: THREE.PointLight
  private fenceSignMat!: THREE.MeshStandardMaterial
  private nursesLight?: THREE.PointLight
  private nursesBetrayed = false
  private moonlight!: THREE.DirectionalLight
  private planarMirror: Reflector | null = null
  private corridorShadowMesh!: THREE.Mesh
  private shadowTeaseProgress = 0
  private shadowTeaseActive = false

  constructor(
    private readonly physics: Physics,
    renderer: THREE.WebGLRenderer,
    shadowMapSize: number,
    enablePlanarReflection = true,
  ) {
    this.mats = createHospitalMaterials()

    // Nocturnal storm HDRI environment + deep clinical fog
    const { envMap, skyMap } = buildNocturnalHdri(renderer)
    this.scene.environment = envMap
    this.scene.background = skyMap
    this.scene.fog = new THREE.FogExp2('#070c10', 0.029)

    // Subtle cold nocturnal ambient bounce (dark enough to keep flashlight vital!)
    this.scene.add(new THREE.HemisphereLight('#355466', '#141c1a', 0.78))

    // Moonlight casting PCF Soft Shadows across the rainy North Courtyard & exterior fence
    this.moonlight = new THREE.DirectionalLight('#6b95b3', 1.15)
    this.moonlight.position.set(16, 26, -34)
    this.moonlight.castShadow = true
    this.moonlight.shadow.mapSize.set(shadowMapSize, shadowMapSize)
    const sc = this.moonlight.shadow.camera
    sc.left = sc.bottom = -28
    sc.right = sc.top = 28
    sc.near = 2
    sc.far = 90
    this.moonlight.shadow.bias = -0.0005
    this.moonlight.shadow.normalBias = 0.03
    this.scene.add(this.moonlight)

    this.buildFloorsAndReflections(enablePlanarReflection)
    this.buildHospitalArchitecture()
    this.buildNursesStation()
    this.buildGenerators()
    this.buildHidingSpots()
    this.buildPickupsAndBeds()
    this.buildCourtyardFenceAndVan()
    this.buildCorridorShadowTease()
  }

  private buildFloorsAndReflections(enablePlanarReflection: boolean): void {
    // Indoor wet ceramic tile floor (32 x 32 m) with uv2 for Ambient Occlusion map!
    const floorGeo = new THREE.PlaneGeometry(33, 33)
    floorGeo.setAttribute('uv2', floorGeo.attributes.uv)
    const floor = new THREE.Mesh(floorGeo, this.mats.wetTileFloor)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)
    this.physics.addStaticBox(new THREE.Vector3(0, -0.25, 0), new THREE.Vector3(34, 0.5, 34))

    // Exterior wet stormy courtyard & escape getaway road (z from -16 to -140!)
    const roadGeo = new THREE.PlaneGeometry(46, 130)
    const road = new THREE.Mesh(roadGeo, this.mats.asphaltWet)
    road.rotation.x = -Math.PI / 2
    road.position.set(0, -0.01, -81)
    road.receiveShadow = true
    this.scene.add(road)
    this.physics.addStaticBox(new THREE.Vector3(0, -0.26, -32), new THREE.Vector3(44, 0.5, 36))

    // REAL-TIME PLANAR REFLECTION water mirror running down the flooded main hospital corridor!
    if (enablePlanarReflection) {
      const mirrorGeo = new THREE.PlaneGeometry(2.8, 25)
      this.planarMirror = new Reflector(mirrorGeo, {
        clipBias: 0.004,
        textureWidth: 256,
        textureHeight: 256,
        color: 0x3b4d52,
      })
      this.planarMirror.rotation.x = -Math.PI / 2
      this.planarMirror.position.set(0, 0.012, -1.5)
      this.scene.add(this.planarMirror)

      // Subtle translucent dark wet film over the reflector so it blends seamlessly with cracked tiles
      const sheen = new THREE.Mesh(
        new THREE.PlaneGeometry(2.9, 25.2),
        new THREE.MeshPhysicalMaterial({
          color: '#0e191e',
          roughness: 0.05,
          metalness: 0.04,
          transparent: true,
          opacity: 0.48,
          clearcoat: 1.0,
          depthWrite: false,
        }),
      )
      sheen.rotation.x = -Math.PI / 2
      sheen.position.set(0, 0.016, -1.5)
      this.scene.add(sheen)
    }

    // Explicit Roughness Map showcase: glossy icy/wet puddles RIGHT NEXT TO matte black rubber safety mats!
    const puddleSpots: Array<[number, number, number]> = [
      [-1.9, 7.5, 1.35],
      [2.1, 2.2, 1.5],
      [-2.0, -6.5, 1.4],
      [9.5, -8.5, 1.7],
      [-9.5, -10.0, 1.6],
      [0, -19.5, 2.6],
    ]
    for (const [px, pz, pr] of puddleSpots) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(pr, 20), this.mats.iceWaterPuddle)
      p.rotation.x = -Math.PI / 2
      p.position.set(px, 0.018, pz)
      this.scene.add(p)
    }

    // Matte black ribbed rubber hospital safety mats along corridor sides & entrances (roughness 0.95)
    const rubberSpots: Array<[number, number, number, number]> = [
      [-2.8, 9.5, 1.6, 4.2],
      [2.8, 9.5, 1.6, 4.2],
      [-2.9, -1.5, 1.4, 3.6],
      [0, -15.4, 3.6, 1.8],
    ]
    for (const [rx, rz, rw, rd] of rubberSpots) {
      const matMesh = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.03, rd), this.mats.matteRubberMat)
      matMesh.position.set(rx, 0.015, rz)
      matMesh.receiveShadow = true
      this.scene.add(matMesh)
    }

    // Hospital Ceiling (y = 4.0)
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(33, 33), this.mats.ceilingTile)
    ceil.rotation.x = Math.PI / 2
    ceil.position.set(0, 4.0, 0)
    this.scene.add(ceil)
  }

  private buildHospitalArchitecture(): void {
    const H = 4.0
    for (const w of HOSPITAL_WALLS) {
      const h = w.h ?? H
      const geo = new THREE.BoxGeometry(w.w, h, w.d)
      geo.setAttribute('uv2', geo.attributes.uv)
      const mat = w.blood ? this.mats.bloodWall : this.mats.peelingWall
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(w.x, h * 0.5, w.z)
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.scene.add(mesh)
      this.physics.addStaticBox(new THREE.Vector3(w.x, h * 0.5, w.z), new THREE.Vector3(w.w, h, w.d))
    }

    // Overhead Flickering Fluorescent Tubes + Volumetric Light Cones!
    // Only 3 hero lamps (front/mid spine & Nurses' Station) carry dynamic PointLights for silky 60fps PBR.
    const lampDefs: Array<{ x: number; z: number; color: string; intensity: number; radius: number; nurses?: boolean; dynamic?: boolean }> = [
      { x: 0, z: 9.5, color: '#a8dec4', intensity: 8.5, radius: 2.5, dynamic: true },
      { x: 0, z: -2.0, color: '#8ecab2', intensity: 7.4, radius: 2.4, dynamic: true },
      { x: 0, z: -9.5, color: '#7db8a2', intensity: 4.8, radius: 2.2 },
      { x: 0, z: -14.5, color: '#d83a44', intensity: 4.8, radius: 2.0 }, // Crimson emergency exit glow
      { x: -9.5, z: -1.5, color: '#e8f7e2', intensity: 11.5, radius: 3.2, nurses: true, dynamic: true }, // Inviting Safe Nurses' Station!
      { x: -10.5, z: -10.5, color: '#7fa89b', intensity: 3.5, radius: 2.1 },
      { x: 10.5, z: -10.0, color: '#6fc8a8', intensity: 5.0, radius: 2.4 }, // Operating Room green volumetric beam
      { x: 10.5, z: 11.0, color: '#c49058', intensity: 4.2, radius: 2.1 }, // Generator room amber bulb
    ]

    for (let i = 0; i < lampDefs.length; i += 1) {
      const def = lampDefs[i]
      const tubeMat = new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: new THREE.Color(def.color),
        emissiveIntensity: 2.4,
        roughness: 0.2,
      })
      const tube = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.16), tubeMat)
      tube.position.set(def.x, 3.92, def.z)
      this.scene.add(tube)

      let light: THREE.PointLight | undefined
      if (def.dynamic) {
        light = new THREE.PointLight(def.color, def.intensity, 22, 1.45)
        light.position.set(def.x, 3.65, def.z)
        this.scene.add(light)
        if (def.nurses) this.nursesLight = light
      }

      const cone = createVolumetricCone(3.7, def.radius, def.color, def.nurses ? 0.24 : 0.16)
      cone.position.set(def.x, 3.9, def.z)
      this.scene.add(cone)

      this.flickerLights.push({
        light,
        tube,
        cone,
        baseIntensity: def.intensity,
        phase: i * 1.9 + 0.4,
        inNursesStation: def.nurses,
      })
    }

    // Glowing Korean Hospital Wayfinding Signs (adds immediate photorealistic Korean horror identity!)
    const exitTex = createKoreanSignCanvas('비상구 · 외곽 펜스', '#2a0508', '#ff3b4a', '#ff1b2d')
    const exitSign = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.56, 0.12),
      new THREE.MeshStandardMaterial({ map: exitTex, emissiveMap: exitTex, emissive: '#ff2b3a', emissiveIntensity: 1.9 }),
    )
    exitSign.position.set(0, 3.45, -15.65)
    this.scene.add(exitSign)

    const nurseTex = createKoreanSignCanvas('간호사실 · 안전구역', '#0d261e', '#a9f5d0', '#6ef5b4')
    const nurseSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.48, 0.1),
      new THREE.MeshStandardMaterial({ map: nurseTex, emissiveMap: nurseTex, emissive: '#6ef5b4', emissiveIntensity: 1.3 }),
    )
    nurseSign.rotation.y = Math.PI * 0.5
    nurseSign.position.set(-4.22, 3.3, -1.7)
    this.scene.add(nurseSign)

    // Exterior North Hospital Facade + Giant Neon Roof Sign visible in the Ambulance SIDE MIRROR!
    const facade = new THREE.Mesh(new THREE.BoxGeometry(33, 9.5, 0.8), this.mats.peelingWall)
    facade.position.set(0, 8.75, -16.1)
    this.scene.add(facade)

    const roofSignTex = createKoreanSignCanvas('제0병동 정신병원', '#1a0608', '#ff3648', '#ff1122')
    const roofSign = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 2.1, 0.25),
      new THREE.MeshStandardMaterial({ map: roofSignTex, emissiveMap: roofSignTex, emissive: '#ff2233', emissiveIntensity: 2.3 }),
    )
    roofSign.position.set(0, 7.6, -16.65)
    roofSign.rotation.y = Math.PI // Faces North (-Z) toward the receding getaway ambulance mirror!
    this.scene.add(roofSign)
  }

  private buildNursesStation(): void {
    // Reception desk inside Nurses' Station (x = -9.5, z = -1.5)
    const desk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.9), this.mats.darkWoodDoor)
    desk.position.set(-9.5, 0.525, -2.8)
    desk.castShadow = true
    desk.receiveShadow = true
    this.scene.add(desk)
    this.physics.addStaticBox(desk.position, new THREE.Vector3(3.2, 1.05, 0.9))
  }

  /** Shatter the player's belief that the lit Nurses' Station is safe! */
  triggerNursesBetrayal(): void {
    this.nursesBetrayed = true
    if (this.nursesLight) {
      this.nursesLight.color.set('#d90c1c')
      this.nursesLight.intensity = 2.4
    }
    for (const fl of this.flickerLights) {
      if (fl.inNursesStation) {
        ;(fl.tube.material as THREE.MeshStandardMaterial).emissive.set('#d90c1c')
        ;(fl.tube.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.15
        fl.cone.visible = false
      }
    }
  }

  resetNursesStation(): void {
    this.nursesBetrayed = false
    if (this.nursesLight) {
      this.nursesLight.color.set('#e6f5e0')
    }
    for (const fl of this.flickerLights) {
      if (fl.inNursesStation) {
        if (fl.light) fl.light.intensity = fl.baseIntensity
        ;(fl.tube.material as THREE.MeshStandardMaterial).emissive.set('#e6f5e0')
        ;(fl.tube.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4
        fl.cone.visible = true
      }
    }
  }

  private buildGenerators(): void {
    const spots: Array<{ id: string; pos: THREE.Vector3; yaw: number }> = [
      { id: 'gen-west', pos: new THREE.Vector3(-12.2, 0, -12.6), yaw: Math.PI * 0.25 },
      { id: 'gen-east', pos: new THREE.Vector3(12.2, 0, -12.2), yaw: -Math.PI * 0.3 },
      { id: 'gen-south', pos: new THREE.Vector3(12.4, 0, 12.2), yaw: -Math.PI * 0.75 },
    ]
    for (const s of spots) {
      const root = new THREE.Group()
      root.position.copy(s.pos)
      root.rotation.y = s.yaw

      // Clean stand-in until Highest-Quality P2 generator.glb attaches
      const standIn = new THREE.Group()
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 0.9), this.mats.rustedMetal)
      body.position.y = 0.58
      body.castShadow = true
      standIn.add(body)
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.85, 8), this.mats.matteRubberMat)
      pipe.position.set(0.45, 1.35, 0)
      standIn.add(pipe)
      root.add(standIn)

      const indMat = new THREE.MeshStandardMaterial({ color: '#ff3040', emissive: '#ff2233', emissiveIntensity: 2.2 })
      const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), indMat)
      indicator.position.set(0, 1.58, 0)
      root.add(indicator)

      const beaconCone = createVolumetricCone(1.8, 0.95, '#ff3b4a', 0.22)
      beaconCone.position.set(0, 1.72, 0)
      root.add(beaconCone)

      this.scene.add(root)
      this.generators.push({ id: s.id, pos: s.pos.clone(), lit: false, root, standIn, beaconCone, indicator })
    }
  }

  setGeneratorLit(gen: GeneratorNode, lit: boolean): void {
    gen.lit = lit
    const col = lit ? '#46f5a4' : '#ff3040'
    const coneMat = gen.beaconCone.material as THREE.ShaderMaterial
    ;(coneMat.uniforms.uColor.value as THREE.Color).set(col)
    coneMat.uniforms.uOpacity.value = lit ? 0.3 : 0.22
    const mat = gen.indicator.material as THREE.MeshStandardMaterial
    mat.color.set(col)
    mat.emissive.set(col)
  }

  private buildHidingSpots(): void {
    // 1. Door Hiding Room (West Nurses' Back Alcove door & East Treatment door) — with turning BRASS DOORKNOB!
    const doorConfigs = [
      {
        id: 'door-west',
        framePos: new THREE.Vector3(-4.5, 0, -1.7),
        rotY: Math.PI * 0.5,
        interactPos: new THREE.Vector3(-5.6, 0, -1.7),
        insidePos: new THREE.Vector3(-5.8, 0, -1.7),
        peekYaw: -Math.PI * 0.5,
        outsideStalkPos: new THREE.Vector3(-2.7, 0, -1.7),
      },
      {
        id: 'door-east',
        framePos: new THREE.Vector3(4.5, 0, 4.8),
        rotY: -Math.PI * 0.5,
        interactPos: new THREE.Vector3(5.6, 0, 4.8),
        insidePos: new THREE.Vector3(5.8, 0, 4.8),
        peekYaw: Math.PI * 0.5,
        outsideStalkPos: new THREE.Vector3(2.7, 0, 4.8),
      },
    ]

    for (const cfg of doorConfigs) {
      const doorGroup = new THREE.Group()
      doorGroup.position.copy(cfg.framePos)
      doorGroup.rotation.y = cfg.rotY

      const doorPivot = new THREE.Group()
      doorPivot.position.set(-0.7, 0, 0)
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.5, 0.1), this.mats.darkWoodDoor)
      panel.position.set(0.7, 1.25, 0)
      panel.castShadow = true
      doorPivot.add(panel)

      // Brass lever handle that visibly twists slowly when the monster lingers outside!!
      const handlePivot = new THREE.Group()
      handlePivot.position.set(1.22, 1.08, 0)
      const knobBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10), this.mats.brassHandle)
      knobBase.rotation.x = Math.PI * 0.5
      handlePivot.add(knobBase)
      for (const sz of [-0.11, 0.11]) {
        const lever = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.036, 0.036), this.mats.brassHandle)
        lever.position.set(-0.08, 0, sz)
        handlePivot.add(lever)
      }
      doorPivot.add(handlePivot)
      // Keep doors slightly ajar when not hiding so corridors remain freely navigable!
      doorPivot.rotation.y = -1.25
      doorGroup.add(doorPivot)
      this.scene.add(doorGroup)

      this.hidingSpots.push({
        id: cfg.id,
        kind: 'door',
        interactPos: cfg.interactPos,
        insidePos: cfg.insidePos,
        peekYaw: cfg.peekYaw,
        outsideStalkPos: cfg.outsideStalkPos,
        handlePivot,
        doorPivot,
        handleTurnPhase: 0,
      })
    }

    // 2. Tall Rusted Steel Hospital Lockers (peek out through dark slots!)
    const lockerConfigs = [
      { id: 'locker-north', pos: new THREE.Vector3(-3.7, 0, -12.2), rotY: Math.PI * 0.5, peekYaw: -Math.PI * 0.5, stalk: new THREE.Vector3(-1.4, 0, -12.2) },
      { id: 'locker-south', pos: new THREE.Vector3(3.7, 0, 9.2), rotY: -Math.PI * 0.5, peekYaw: Math.PI * 0.5, stalk: new THREE.Vector3(1.4, 0, 9.2) },
    ]
    for (const lc of lockerConfigs) {
      const g = new THREE.Group()
      g.position.copy(lc.pos)
      g.rotation.y = lc.rotY
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.25, 0.8), this.mats.rustedMetal)
      shell.position.y = 1.125
      shell.castShadow = true
      g.add(shell)
      const handlePivot = new THREE.Group()
      handlePivot.position.set(0.32, 1.15, 0.42)
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), this.mats.brassHandle)
      handlePivot.add(latch)
      g.add(handlePivot)
      this.scene.add(g)

      const forward = new THREE.Vector3(Math.sin(lc.rotY), 0, Math.cos(lc.rotY))
      this.hidingSpots.push({
        id: lc.id,
        kind: 'locker',
        interactPos: lc.pos.clone().addScaledVector(forward, 1.1),
        insidePos: lc.pos.clone().addScaledVector(forward, 0.25),
        peekYaw: lc.peekYaw,
        outsideStalkPos: lc.stalk,
        handlePivot,
        handleTurnPhase: 0,
      })
    }
  }

  private buildPickupsAndBeds(): void {
    const pickupDefs: Array<{ id: string; kind: 'battery' | 'vision'; pos: THREE.Vector3 }> = [
      { id: 'bat-1', kind: 'battery', pos: new THREE.Vector3(-8.2, 0, 1.2) },
      { id: 'bat-2', kind: 'battery', pos: new THREE.Vector3(9.5, 0, -2.5) },
      { id: 'bat-3', kind: 'battery', pos: new THREE.Vector3(-11.0, 0, 10.5) },
      { id: 'vis-1', kind: 'vision', pos: new THREE.Vector3(0, 0, 5.2) }, // Right down the spine so player discovers Vision-Peeking early!
      { id: 'vis-2', kind: 'vision', pos: new THREE.Vector3(10.8, 0, -7.8) },
    ]
    for (const d of pickupDefs) {
      const root = new THREE.Group()
      root.position.copy(d.pos)
      const standIn = new THREE.Group()
      if (d.kind === 'battery') {
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.28, 12),
          new THREE.MeshStandardMaterial({ color: '#e6b840', emissive: '#664800', emissiveIntensity: 0.7, roughness: 0.35, metalness: 0.5 }),
        )
        cyl.position.y = 0.28
        standIn.add(cyl)
      } else {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, 0.32, 0.28),
          new THREE.MeshStandardMaterial({ color: '#2b3a34', emissive: '#1e6e48', emissiveIntensity: 0.85, roughness: 0.45 }),
        )
        box.position.y = 0.35
        standIn.add(box)
      }
      root.add(standIn)
      // Subtle clinical status LED dot (no arcade floor circle breaking photorealism)
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 8, 8),
        new THREE.MeshBasicMaterial({ color: d.kind === 'vision' ? '#5ef5a8' : '#ffcf55' }),
      )
      led.position.set(0, 0.44, 0)
      root.add(led)
      this.scene.add(root)
      this.pickups.push({ id: d.id, kind: d.kind, pos: d.pos.clone(), taken: false, root, standIn })
    }

    // Abandoned hospital gurney beds positioned along psychiatric & surgery rooms (swapped with hospital_bed.glb!)
    const bedSpots: Array<[number, number, number]> = [
      [-13.5, -8.5, Math.PI * 0.5],
      [-7.8, -13.4, 0.12],
      [13.4, -8.2, -Math.PI * 0.45],
      [13.2, 2.2, -Math.PI * 0.55],
      [-13.0, 12.6, Math.PI * 0.3],
    ]
    for (const [bx, bz, byaw] of bedSpots) {
      const root = new THREE.Group()
      root.position.set(bx, 0, bz)
      root.rotation.y = byaw
      const standIn = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.72, 2.05), this.mats.rustedMetal)
      standIn.position.y = 0.36
      standIn.castShadow = true
      root.add(standIn)
      this.scene.add(root)
      this.bedAnchors.push({ root, standIn })
    }
  }

  private buildCourtyardFenceAndVan(): void {
    // Perimeter Barbed Chain-Link Fence at z = -24.4
    const fence = new THREE.Mesh(new THREE.PlaneGeometry(34, 3.4), this.mats.fenceMesh)
    fence.position.set(0, 1.7, -24.4)
    this.scene.add(fence)
    for (let px = -15; px <= 15; px += 3) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.55, 8), this.mats.rustedMetal)
      post.position.set(px, 1.77, -24.4)
      post.castShadow = true
      this.scene.add(post)
    }

    // Escape Gate Beacon above center fence (Red = locked, Green = climb over!)
    this.fenceSignMat = new THREE.MeshStandardMaterial({
      color: '#ff2b3a',
      emissive: '#ff1f2e',
      emissiveIntensity: 2.2,
      roughness: 0.25,
    })
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), this.fenceSignMat)
    lamp.position.set(0, 3.55, -24.3)
    this.scene.add(lamp)

    this.fenceBeacon = new THREE.PointLight('#ff2b3a', 4.5, 14, 1.7)
    this.fenceBeacon.position.set(0, 3.5, -23.8)
    this.scene.add(this.fenceBeacon)

    // Physical fence collider keeps player inside courtyard until climbing via cinematic!
    this.physics.addStaticBox(new THREE.Vector3(0, 1.8, -24.55), new THREE.Vector3(34, 3.6, 0.35))
    // Courtyard side walls so player stays in the rainy compound
    this.physics.addStaticBox(new THREE.Vector3(-16.25, 1.8, -20.5), new THREE.Vector3(0.5, 3.6, 9))
    this.physics.addStaticBox(new THREE.Vector3(16.25, 1.8, -20.5), new THREE.Vector3(0.5, 3.6, 9))

    // Parked 1990s Korean Hospital Escape Ambulance right outside the fence (z = -28.8)!
    this.vanAnchor.position.set(0, 0, -28.8)
    this.vanAnchor.rotation.y = Math.PI
    this.vanStandIn = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.2, 4.6), this.mats.rustedMetal)
    this.vanStandIn.position.y = 1.1
    this.vanAnchor.add(this.vanStandIn)
    this.scene.add(this.vanAnchor)

    // Twin volumetric headlight cones illuminating the rainy escape road ahead of the ambulance!
    for (const hx of [-0.72, 0.72]) {
      const beam = createVolumetricCone(8.5, 2.2, '#d8ebff', 0.24)
      beam.position.set(hx, 0.92, 2.25)
      beam.rotation.x = -Math.PI * 0.5 + 0.08
      this.vanAnchor.add(beam)
    }
  }

  /** Eerie distant corridor shadow silhouette that glides across the far end before the monster ever reveals itself! */
  private buildCorridorShadowTease(): void {
    const mat = new THREE.MeshBasicMaterial({ color: '#030506', transparent: true, opacity: 0.88 })
    this.corridorShadowMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.65, 6, 10), mat)
    this.corridorShadowMesh.position.set(-4.2, 1.25, -9.8)
    this.corridorShadowMesh.visible = false
    this.scene.add(this.corridorShadowMesh)
  }

  triggerShadowTease(): void {
    this.shadowTeaseActive = true
    this.shadowTeaseProgress = 0
    this.corridorShadowMesh.visible = true
  }

  setFenceUnlocked(unlocked: boolean): void {
    const col = unlocked ? '#48f5a2' : '#ff2b3a'
    this.fenceSignMat.color.set(col)
    this.fenceSignMat.emissive.set(col)
    this.fenceBeacon.color.set(col)
    this.fenceBeacon.intensity = unlocked ? 7.5 : 4.5
  }

  /** Swap stand-in meshes with our Highest-Quality P2 GLB props once streamed in! */
  attachPropModels(models: PropModelSet): void {
    if (models.generator) {
      for (const gen of this.generators) {
        gen.root.remove(gen.standIn)
        gen.root.add(fitGltfProp(models.generator.scene, 1.48))
      }
    }
    if (models.escape_van) {
      this.vanAnchor.remove(this.vanStandIn)
      this.vanAnchor.add(fitGltfProp(models.escape_van.scene, 2.35))
    }
    if (models.vision_device) {
      for (const p of this.pickups) {
        if (p.kind !== 'vision') continue
        p.root.remove(p.standIn)
        const m = fitGltfProp(models.vision_device.scene, 0.44)
        m.position.y = 0.24
        p.root.add(m)
      }
    }
    if (models.hospital_bed) {
      for (const b of this.bedAnchors) {
        b.root.remove(b.standIn)
        b.root.add(fitGltfProp(models.hospital_bed.scene, 1.45))
      }
    }
  }

  update(dt: number, elapsed: number, silenceDrop: boolean, escapeClimax: boolean): void {
    // Flickering old hospital fluorescent lights + volumetric cones (go eerie/dim during silence drop!)
    for (const fl of this.flickerLights) {
      if (fl.inNursesStation && this.nursesBetrayed) continue
      const wave = Math.sin(elapsed * 7.5 + fl.phase) * Math.sin(elapsed * 23.1 + fl.phase * 2.3)
      let mult = wave > 0.86 ? 0.18 : wave > 0.72 ? 0.62 : 1.0
      if (silenceDrop) mult *= 0.28
      if (escapeClimax) {
        fl.light?.color.set('#e82c3a')
        ;(fl.tube.material as THREE.MeshStandardMaterial).emissive.set('#ff2233')
        ;((fl.cone.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).set('#d92634')
      }
      if (fl.light) fl.light.intensity = fl.baseIntensity * mult
      ;(fl.tube.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.2 * mult
      ;((fl.cone.material as THREE.ShaderMaterial).uniforms.uOpacity.value as number) = (fl.inNursesStation ? 0.2 : 0.13) * mult
    }

    if (this.nursesBetrayed && this.nursesLight) {
      this.nursesLight.intensity = 1.8 + Math.abs(Math.sin(elapsed * 6.5)) * 3.6
    }

    // Floating slow rotation on uncollected pickups
    for (const p of this.pickups) {
      p.root.visible = !p.taken
      if (!p.taken) p.root.rotation.y = elapsed * 1.1
    }

    // Animate door handles slowly turning when the monster lingers outside!
    for (const hs of this.hidingSpots) {
      if (hs.handleTurnPhase > 0) {
        hs.handleTurnPhase = Math.max(0, hs.handleTurnPhase - dt)
        hs.handlePivot.rotation.z = Math.sin(elapsed * 5.2) * 0.65
      } else {
        hs.handlePivot.rotation.z = THREE.MathUtils.damp(hs.handlePivot.rotation.z, 0, 8, dt)
      }
    }

    // Early psychological dread shadow gliding across the distant corridor mist!
    if (this.shadowTeaseActive) {
      this.shadowTeaseProgress += dt * 0.85
      this.corridorShadowMesh.position.x = THREE.MathUtils.lerp(-4.2, 4.2, this.shadowTeaseProgress)
      if (this.shadowTeaseProgress >= 1) {
        this.shadowTeaseActive = false
        this.corridorShadowMesh.visible = false
      }
    }
  }

  dispose(): void {
    this.mats.dispose()
    this.planarMirror?.dispose()
  }
}
