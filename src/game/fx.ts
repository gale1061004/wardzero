import * as THREE from 'three'

type BurstParticle = {
  life: number
  max: number
  pos: THREE.Vector3
  vel: THREE.Vector3
  size: number
  color: THREE.Color
  gravity: number
}

const MAX_BURST = 480
const DUST_COUNT = 260
const RAIN_COUNT = 420

/**
 * Photorealistic atmospheric & gore particle effects:
 * - Floating corridor dust motes illuminated by volumetric fluorescent & flashlight beams
 * - Heavy nocturnal storm rain sheets falling in the North Courtyard & escape road
 * - Pooled burst InstancedMesh for arterial bisection blood splatter, generator sparks, and melting monster acid steam
 */
export class HorrorFx {
  readonly group = new THREE.Group()
  private readonly burstMesh: THREE.InstancedMesh
  private readonly dustPoints: THREE.Points
  private readonly rainLines: THREE.LineSegments
  private bursts: BurstParticle[] = []
  private readonly dummy = new THREE.Object3D()
  private readonly dustBase: Float32Array
  private readonly rainPos: Float32Array

  constructor() {
    // 1. Pooled burst particles (blood, sparks, boiling acid steam)
    const burstMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false })
    this.burstMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.08, 0), burstMat, MAX_BURST)
    this.burstMesh.frustumCulled = false
    this.burstMesh.count = 0
    this.burstMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.burstMesh.setColorAt(0, new THREE.Color('#ffffff'))
    this.group.add(this.burstMesh)

    // 2. Corridor drifting dust / fungal spore particles
    const dustPos = new Float32Array(DUST_COUNT * 3)
    this.dustBase = new Float32Array(DUST_COUNT * 3)
    for (let i = 0; i < DUST_COUNT; i += 1) {
      const x = (Math.random() - 0.5) * 34
      const y = 0.25 + Math.random() * 3.4
      const z = -16 + Math.random() * 33
      dustPos[i * 3] = this.dustBase[i * 3] = x
      dustPos[i * 3 + 1] = this.dustBase[i * 3 + 1] = y
      dustPos[i * 3 + 2] = this.dustBase[i * 3 + 2] = z
    }
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
    const dustMat = new THREE.PointsMaterial({
      color: '#a9c7bc',
      size: 0.045,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.dustPoints = new THREE.Points(dustGeo, dustMat)
    this.dustPoints.frustumCulled = false
    this.group.add(this.dustPoints)

    // 3. Heavy exterior courtyard storm rain streaks (z < -15)
    this.rainPos = new Float32Array(RAIN_COUNT * 6)
    for (let i = 0; i < RAIN_COUNT; i += 1) {
      const rx = (Math.random() - 0.5) * 38
      const ry = Math.random() * 14
      const rz = -15.5 - Math.random() * 85
      this.setRainDrop(i, rx, ry, rz)
    }
    const rainGeo = new THREE.BufferGeometry()
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3))
    const rainMat = new THREE.LineBasicMaterial({
      color: '#9dbbd0',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat)
    this.rainLines.frustumCulled = false
    this.group.add(this.rainLines)
  }

  private setRainDrop(i: number, x: number, y: number, z: number): void {
    const o = i * 6
    this.rainPos[o] = x
    this.rainPos[o + 1] = y
    this.rainPos[o + 2] = z
    this.rainPos[o + 3] = x - 0.09
    this.rainPos[o + 4] = y - 0.65
    this.rainPos[o + 5] = z + 0.06
  }

  burstBlood(at: THREE.Vector3, count = 70): void {
    const c1 = new THREE.Color('#7c060c')
    const c2 = new THREE.Color('#c2111d')
    for (let i = 0; i < count; i += 1) {
      const dir = new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.25 + Math.random() * 1.15, (Math.random() - 0.5) * 1.4).normalize()
      this.spawn({
        life: 0,
        max: 0.75 + Math.random() * 0.7,
        pos: at.clone(),
        vel: dir.multiplyScalar(2.2 + Math.random() * 4.8),
        size: 0.65 + Math.random() * 1.2,
        color: Math.random() > 0.4 ? c1 : c2,
        gravity: -11.5,
      })
    }
  }

  burstSparks(at: THREE.Vector3, count = 32): void {
    const c = new THREE.Color('#9beeff')
    for (let i = 0; i < count; i += 1) {
      const dir = new THREE.Vector3(Math.random() - 0.5, 0.4 + Math.random(), Math.random() - 0.5).normalize()
      this.spawn({
        life: 0,
        max: 0.35 + Math.random() * 0.35,
        pos: at.clone(),
        vel: dir.multiplyScalar(3.5 + Math.random() * 5.2),
        size: 0.45 + Math.random() * 0.55,
        color: c,
        gravity: -14,
      })
    }
  }

  emitAcidSteam(at: THREE.Vector3): void {
    const c = Math.random() > 0.4 ? new THREE.Color('#6b181f') : new THREE.Color('#86998a')
    for (let i = 0; i < 4; i += 1) {
      this.spawn({
        life: 0,
        max: 0.95 + Math.random() * 0.65,
        pos: at.clone(),
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.4 + Math.random() * 1.8, (Math.random() - 0.5) * 0.9),
        size: 1.1 + Math.random() * 1.4,
        color: c,
        gravity: 0.4,
      })
    }
  }

  private spawn(p: BurstParticle): void {
    if (this.bursts.length >= MAX_BURST) this.bursts.shift()
    this.bursts.push(p)
  }

  update(dt: number, elapsed: number, focusZ = 0): void {
    // Animate indoor dust motes gently floating
    const dustAttr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < DUST_COUNT; i += 1) {
      const bx = this.dustBase[i * 3]
      const by = this.dustBase[i * 3 + 1]
      const bz = this.dustBase[i * 3 + 2]
      dustAttr.setXYZ(
        i,
        bx + Math.sin(elapsed * 0.45 + i * 0.7) * 0.32,
        by + Math.cos(elapsed * 0.35 + i * 1.1) * 0.18,
        bz + Math.sin(elapsed * 0.3 + i * 1.3) * 0.32,
      )
    }
    dustAttr.needsUpdate = true

    // Animate stormy rain falling around exterior courtyard & escape road
    const rainCenterZ = Math.min(-24, focusZ - 6)
    for (let i = 0; i < RAIN_COUNT; i += 1) {
      const o = i * 6
      let x = this.rainPos[o] - 1.4 * dt
      let y = this.rainPos[o + 1] - 18.5 * dt
      let z = this.rainPos[o + 2] + 0.9 * dt
      if (y < 0.05) {
        x = (Math.random() - 0.5) * 38
        y = 11 + Math.random() * 5
        z = Math.min(-15.5, rainCenterZ + (Math.random() - 0.5) * 58)
      }
      this.setRainDrop(i, x, y, z)
    }
    ;(this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true

    // Animate pooled burst particles
    this.bursts = this.bursts.filter(p => (p.life += dt) < p.max)
    this.bursts.forEach((p, i) => {
      p.vel.y += p.gravity * dt
      p.vel.multiplyScalar(Math.max(0, 1 - 1.6 * dt))
      p.pos.addScaledVector(p.vel, dt)
      if (p.pos.y < 0.04) {
        p.pos.y = 0.04
        p.vel.multiplyScalar(0.35)
      }
      const k = Math.max(0.01, 1 - p.life / p.max)
      this.dummy.position.copy(p.pos)
      this.dummy.scale.setScalar(p.size * k)
      this.dummy.rotation.set(p.life * 4, p.life * 3, 0)
      this.dummy.updateMatrix()
      this.burstMesh.setMatrixAt(i, this.dummy.matrix)
      this.burstMesh.setColorAt(i, p.color)
    })
    this.burstMesh.count = this.bursts.length
    this.burstMesh.instanceMatrix.needsUpdate = true
    if (this.burstMesh.instanceColor) this.burstMesh.instanceColor.needsUpdate = true
  }

  clear(): void {
    this.bursts = []
    this.burstMesh.count = 0
  }
}
