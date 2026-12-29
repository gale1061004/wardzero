import * as THREE from 'three'

/**
 * Deterministic PRNG for repeatable PBR surface texture synthesis.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Generate Normal map from a grayscale height buffer via Sobel gradient. */
function heightToNormalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = at(x - 1, y - 1), tc = at(x, y - 1), tr = at(x + 1, y - 1)
      const ml = at(x - 1, y), mr = at(x + 1, y)
      const bl = at(x - 1, y + 1), bc = at(x, y + 1), br = at(x + 1, y + 1)
      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength
      const nz = 1.0
      const len = Math.sqrt(dx * dx + dy * dy + nz * nz) || 1
      const i = (y * size + x) * 4
      img.data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255)
      img.data[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255)
      img.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function makeTexture(canvas: HTMLCanvasElement, color: boolean, repeatX = 1, repeatY = repeatX): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  if (color) tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

/**
 * Create a dark nocturnal storm-cloud HDRI sky environment for realistic specular reflections
 * on wet hospital tiles, iced puddles, metal doors, and vehicle mirrors.
 */
export function buildNocturnalHdri(renderer: THREE.WebGLRenderer): { envMap: THREE.Texture; skyMap: THREE.CanvasTexture } {
  const w = 512
  const h = 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0.0, '#04080e')
  grad.addColorStop(0.28, '#0c1824')
  grad.addColorStop(0.47, '#1b2d3b')
  grad.addColorStop(0.51, '#121c22')
  grad.addColorStop(0.65, '#070a0d')
  grad.addColorStop(1.0, '#030406')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // Eerie pale moon break through overcast storm clouds for HDR specular glints.
  const moon = ctx.createRadialGradient(w * 0.72, h * 0.24, 3, w * 0.72, h * 0.24, 72)
  moon.addColorStop(0, 'rgba(215, 238, 255, 0.95)')
  moon.addColorStop(0.2, 'rgba(135, 178, 205, 0.48)')
  moon.addColorStop(1, 'rgba(12, 24, 36, 0)')
  ctx.fillStyle = moon
  ctx.fillRect(0, 0, w, h)

  // Subtle distant crimson emergency beacon horizon haze.
  const redHaze = ctx.createRadialGradient(w * 0.26, h * 0.48, 2, w * 0.26, h * 0.48, 60)
  redHaze.addColorStop(0, 'rgba(180, 28, 36, 0.42)')
  redHaze.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = redHaze
  ctx.fillRect(0, 0, w, h)

  // Storm cloud bands.
  const rand = mulberry32(9001)
  for (let i = 0; i < 65; i += 1) {
    const cx = rand() * w
    const cy = rand() * h * 0.46
    const rx = 24 + rand() * 72
    const ry = 5 + rand() * 14
    const cg = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx)
    const bright = rand() > 0.65 ? 'rgba(62, 92, 114, 0.22)' : 'rgba(4, 8, 12, 0.34)'
    cg.addColorStop(0, bright)
    cg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(1, ry / rx)
    ctx.fillStyle = cg
    ctx.beginPath()
    ctx.arc(0, 0, rx, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  const skyMap = new THREE.CanvasTexture(c)
  skyMap.mapping = THREE.EquirectangularReflectionMapping
  skyMap.colorSpace = THREE.SRGBColorSpace

  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const envRT = pmrem.fromEquirectangular(skyMap)
  pmrem.dispose()
  return { envMap: envRT.texture, skyMap }
}

export type HospitalMaterialSet = {
  wetTileFloor: THREE.MeshStandardMaterial
  iceWaterPuddle: THREE.MeshPhysicalMaterial
  matteRubberMat: THREE.MeshStandardMaterial
  peelingWall: THREE.MeshStandardMaterial
  bloodWall: THREE.MeshStandardMaterial
  ceilingTile: THREE.MeshStandardMaterial
  rustedMetal: THREE.MeshStandardMaterial
  darkWoodDoor: THREE.MeshStandardMaterial
  brassHandle: THREE.MeshStandardMaterial
  fenceMesh: THREE.MeshStandardMaterial
  asphaltWet: THREE.MeshStandardMaterial
  sssFlesh: THREE.MeshPhysicalMaterial
  meltSludge: THREE.MeshPhysicalMaterial
  dispose(): void
}

/**
 * Synthesize high-contrast PBR materials with explicit:
 * - Normal maps (cracked grout, peeling plaster, ribbed rubber, rusted steel)
 * - Roughness maps (contrasting icy/wet glossy reflections [0.05..0.14] against matte rubber [0.88..0.96])
 * - Ambient Occlusion maps (contact shadowing in tile seams, baseboard grime, crevices)
 * - Subsurface Scattering material for grotesque mutated monster tissue
 */
export function createHospitalMaterials(): HospitalMaterialSet {
  const disposables: Array<{ dispose(): void }> = []
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x)
    return x
  }

  // 1. Wet Cracked Ceramic Hospital Tile Floor (Normal + Wet/Dry Roughness + Seam AO)
  const tileSize = 256
  const tileDiff = document.createElement('canvas')
  const tileRough = document.createElement('canvas')
  const tileAo = document.createElement('canvas')
  tileDiff.width = tileRough.width = tileAo.width = tileSize
  tileDiff.height = tileRough.height = tileAo.height = tileSize
  const dCtx = tileDiff.getContext('2d')!
  const rCtx = tileRough.getContext('2d')!
  const aCtx = tileAo.getContext('2d')!
  const tileHeight = new Float32Array(tileSize * tileSize)
  const rand = mulberry32(404)

  const grid = 4
  const cell = tileSize / grid
  dCtx.fillStyle = '#181e1c'
  dCtx.fillRect(0, 0, tileSize, tileSize)
  rCtx.fillStyle = '#999999' // ~0.60 dry baseline
  rCtx.fillRect(0, 0, tileSize, tileSize)
  aCtx.fillStyle = '#ffffff'
  aCtx.fillRect(0, 0, tileSize, tileSize)

  for (let gy = 0; gy < grid; gy += 1) {
    for (let gx = 0; gx < grid; gx += 1) {
      const x0 = gx * cell
      const y0 = gy * cell
      const shade = 112 + Math.floor(rand() * 24)
      dCtx.fillStyle = `rgb(${shade - 6}, ${shade + 4}, ${shade - 4})`
      dCtx.fillRect(x0 + 2, y0 + 2, cell - 4, cell - 4)

      // Grime staining near corners
      const stain = dCtx.createRadialGradient(x0 + cell * 0.5, y0 + cell * 0.5, 4, x0 + cell * 0.5, y0 + cell * 0.5, cell * 0.72)
      stain.addColorStop(0, 'rgba(30, 38, 34, 0)')
      stain.addColorStop(1, `rgba(14, 18, 16, ${0.28 + rand() * 0.25})`)
      dCtx.fillStyle = stain
      dCtx.fillRect(x0 + 2, y0 + 2, cell - 4, cell - 4)

      // Grout AO darkening around seams
      aCtx.strokeStyle = 'rgba(22, 22, 22, 0.92)'
      aCtx.lineWidth = 4
      aCtx.strokeRect(x0 + 1, y0 + 1, cell - 2, cell - 2)
    }
  }

  // Wet/icy reflective puddles painted directly into the Roughness map (dark = 0.05 mirror-like wet/ice!)
  for (let p = 0; p < 5; p += 1) {
    const px = rand() * tileSize
    const py = rand() * tileSize
    const pr = 26 + rand() * 44
    const rg = rCtx.createRadialGradient(px, py, 2, px, py, pr)
    rg.addColorStop(0, 'rgba(14, 14, 14, 0.96)') // ~0.05 icy-wet glossy reflection
    rg.addColorStop(0.6, 'rgba(28, 28, 28, 0.85)')
    rg.addColorStop(1, 'rgba(150, 150, 150, 0)')
    rCtx.fillStyle = rg
    rCtx.beginPath()
    rCtx.arc(px, py, pr, 0, Math.PI * 2)
    rCtx.fill()

    // Slightly darker wet albedo where water sits
    const dg = dCtx.createRadialGradient(px, py, 2, px, py, pr)
    dg.addColorStop(0, 'rgba(8, 16, 20, 0.42)')
    dg.addColorStop(1, 'rgba(0, 0, 0, 0)')
    dCtx.fillStyle = dg
    dCtx.beginPath()
    dCtx.arc(px, py, pr, 0, Math.PI * 2)
    dCtx.fill()
  }

  // Populate height buffer for tile grout + subtle cracks
  for (let y = 0; y < tileSize; y += 1) {
    for (let x = 0; x < tileSize; x += 1) {
      const gx = x % cell
      const gy = y % cell
      const seam = gx < 3 || gy < 3 || gx > cell - 3 || gy > cell - 3
      tileHeight[y * tileSize + x] = seam ? 0.15 : 0.82 + (rand() - 0.5) * 0.08
    }
  }
  const tileNormCanvas = heightToNormalCanvas(tileHeight, tileSize, 2.2)

  const wetTileFloor = track(
    new THREE.MeshStandardMaterial({
      map: track(makeTexture(tileDiff, true, 16, 16)),
      normalMap: track(makeTexture(tileNormCanvas, false, 16, 16)),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: track(makeTexture(tileRough, false, 16, 16)),
      aoMap: track(makeTexture(tileAo, false, 16, 16)),
      aoMapIntensity: 0.9,
      roughness: 0.92,
      metalness: 0.08,
      envMapIntensity: 0.72,
    }),
  )

  // 2. Frozen/Wet Icy Specular Puddle Overlay (ultra-low roughness 0.04 vs matte rubber!)
  const iceWaterPuddle = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#213640'),
      roughness: 0.05,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 0.95,
      transparent: true,
      opacity: 0.62,
      envMapIntensity: 1.0,
    }),
  )

  // 3. Matte Ribbed Black Rubber Safety Mat / Bumper (explicit high roughness 0.92 contrasting ice/wet floor!)
  const rubSize = 128
  const rubDiff = document.createElement('canvas')
  const rubRough = document.createElement('canvas')
  rubDiff.width = rubRough.width = rubSize
  rubDiff.height = rubRough.height = rubSize
  const rd = rubDiff.getContext('2d')!
  const rr = rubRough.getContext('2d')!
  const rubH = new Float32Array(rubSize * rubSize)
  rd.fillStyle = '#1b1d1e'
  rd.fillRect(0, 0, rubSize, rubSize)
  rr.fillStyle = '#ebebe8' // ~0.92 matte rubber roughness!
  rr.fillRect(0, 0, rubSize, rubSize)
  for (let y = 0; y < rubSize; y += 1) {
    const rib = Math.sin((y / rubSize) * Math.PI * 16) * 0.5 + 0.5
    for (let x = 0; x < rubSize; x += 1) {
      rubH[y * rubSize + x] = rib * 0.75 + (rand() - 0.5) * 0.1
    }
    rd.fillStyle = `rgba(38, 42, 44, ${rib * 0.32})`
    rd.fillRect(0, y, rubSize, 1)
  }
  const matteRubberMat = track(
    new THREE.MeshStandardMaterial({
      map: track(makeTexture(rubDiff, true, 2, 6)),
      normalMap: track(makeTexture(heightToNormalCanvas(rubH, rubSize, 2.4), false, 2, 6)),
      roughnessMap: track(makeTexture(rubRough, false, 2, 6)),
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.18,
    }),
  )

  // 4. Peeling Clinical Plaster Wall with Baseboard Contact AO + Damp Mold
  const wallSize = 256
  const wallDiff = document.createElement('canvas')
  const wallAo = document.createElement('canvas')
  const wallRough = document.createElement('canvas')
  wallDiff.width = wallAo.width = wallRough.width = wallSize
  wallDiff.height = wallAo.height = wallRough.height = wallSize
  const wd = wallDiff.getContext('2d')!
  const wa = wallAo.getContext('2d')!
  const wr = wallRough.getContext('2d')!
  const wallH = new Float32Array(wallSize * wallSize)

  // Upper dingy plaster + lower sickly sage-green hospital wainscot
  wd.fillStyle = '#5c635e'
  wd.fillRect(0, 0, wallSize, wallSize * 0.58)
  wd.fillStyle = '#384b44'
  wd.fillRect(0, wallSize * 0.58, wallSize, wallSize * 0.42)
  wd.fillStyle = '#202624'
  wd.fillRect(0, wallSize * 0.57, wallSize, 5)
  wd.fillRect(0, wallSize * 0.92, wallSize, wallSize * 0.08)

  // Contact AO gradient near ceiling & floor baseboard
  const aoGrad = wa.createLinearGradient(0, 0, 0, wallSize)
  aoGrad.addColorStop(0, '#555555')
  aoGrad.addColorStop(0.14, '#ffffff')
  aoGrad.addColorStop(0.84, '#eeeeee')
  aoGrad.addColorStop(1, '#323232')
  wa.fillStyle = aoGrad
  wa.fillRect(0, 0, wallSize, wallSize)

  wr.fillStyle = '#cfcfcf' // dry matte plaster ~0.81
  wr.fillRect(0, 0, wallSize, wallSize)

  // Peeling damp patches and water streaks
  for (let i = 0; i < 42; i += 1) {
    const x = rand() * wallSize
    const y = rand() * wallSize
    const r = 8 + rand() * 24
    wd.fillStyle = rand() > 0.45 ? 'rgba(26, 30, 28, 0.36)' : 'rgba(108, 114, 102, 0.28)'
    wd.beginPath()
    wd.arc(x, y, r, 0, Math.PI * 2)
    wd.fill()
    // Damp streaks are glossier
    if (rand() > 0.55) {
      wr.fillStyle = 'rgba(72, 72, 72, 0.55)'
      wr.fillRect(x, y, 3 + rand() * 6, 18 + rand() * 52)
    }
  }
  for (let y = 0; y < wallSize; y += 1) {
    for (let x = 0; x < wallSize; x += 1) {
      const strip = Math.abs(y - wallSize * 0.58) < 3 ? 0.95 : 0.5
      wallH[y * wallSize + x] = strip + (rand() - 0.5) * 0.28
    }
  }

  const wallDiffTex = track(makeTexture(wallDiff, true, 1, 1))
  const wallNormTex = track(makeTexture(heightToNormalCanvas(wallH, wallSize, 1.9), false, 1, 1))
  const wallRoughTex = track(makeTexture(wallRough, false, 1, 1))
  const wallAoTex = track(makeTexture(wallAo, false, 1, 1))

  const peelingWall = track(
    new THREE.MeshStandardMaterial({
      map: wallDiffTex,
      normalMap: wallNormTex,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: wallRoughTex,
      aoMap: wallAoTex,
      aoMapIntensity: 0.95,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.4,
    }),
  )

  // 5. Blood-streaked Horror Wall Variant
  const bloodCanvas = document.createElement('canvas')
  bloodCanvas.width = wallSize
  bloodCanvas.height = wallSize
  const bc = bloodCanvas.getContext('2d')!
  bc.drawImage(wallDiff, 0, 0)
  for (let i = 0; i < 18; i += 1) {
    const bx = 24 + rand() * (wallSize - 48)
    const by = 40 + rand() * (wallSize - 110)
    bc.fillStyle = `rgba(92, 8, 12, ${0.48 + rand() * 0.35})`
    bc.beginPath()
    bc.arc(bx, by, 6 + rand() * 14, 0, Math.PI * 2)
    bc.fill()
    bc.fillRect(bx - 2, by, 3 + rand() * 4, 24 + rand() * 75)
  }
  const bloodWall = track(
    new THREE.MeshStandardMaterial({
      map: track(makeTexture(bloodCanvas, true, 1, 1)),
      normalMap: wallNormTex,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: wallRoughTex,
      aoMap: wallAoTex,
      aoMapIntensity: 1.0,
      roughness: 0.85,
      metalness: 0.06,
      envMapIntensity: 0.45,
    }),
  )

  // 6. Stained Acoustic Hospital Ceiling Tiles
  const ceilingTile = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#272e2c'),
      normalMap: wallNormTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.2,
    }),
  )

  // 7. Rusted Steel (lockers, doors, generator cages)
  const rustedMetal = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3b4647'),
      normalMap: wallNormTex,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.56,
      metalness: 0.68,
      envMapIntensity: 0.6,
    }),
  )

  const darkWoodDoor = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2e3835'),
      normalMap: wallNormTex,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.72,
      metalness: 0.14,
      envMapIntensity: 0.35,
    }),
  )

  const brassHandle = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9e8656'),
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 0.75,
    }),
  )

  // 8. Perimeter Barbed Chain-Link Fence Texture
  const fenceC = document.createElement('canvas')
  fenceC.width = 128
  fenceC.height = 128
  const fc = fenceC.getContext('2d')!
  fc.clearRect(0, 0, 128, 128)
  fc.strokeStyle = '#6c7678'
  fc.lineWidth = 4
  for (let i = -128; i <= 256; i += 24) {
    fc.beginPath(); fc.moveTo(i, 0); fc.lineTo(i + 128, 128); fc.stroke()
    fc.beginPath(); fc.moveTo(i + 128, 0); fc.lineTo(i, 128); fc.stroke()
  }
  const fenceTex = track(makeTexture(fenceC, true, 10, 3))
  const fenceMesh = track(
    new THREE.MeshStandardMaterial({
      map: fenceTex,
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
      roughness: 0.45,
      metalness: 0.78,
      envMapIntensity: 0.65,
    }),
  )

  // 9. Rain-Slicked Courtyard Asphalt (wet mirror sheen + high roughness grain)
  const asphaltWet = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#191f24'),
      normalMap: wallNormTex,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: track(makeTexture(tileRough, false, 8, 8)),
      roughness: 0.62,
      metalness: 0.12,
      envMapIntensity: 0.75,
    }),
  )

  // 10. Subsurface Scattering (SSS) Grotesque Mutated Organic Flesh Material
  const sssFlesh = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#784c4b'),
      emissive: new THREE.Color('#1e0406'),
      emissiveIntensity: 0.35,
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.85,
      clearcoatRoughness: 0.18,
      transmission: 0.16,
      thickness: 0.75,
      attenuationColor: new THREE.Color('#9e0c18'),
      attenuationDistance: 0.45,
      sheen: 0.55,
      sheenColor: new THREE.Color('#a4202a'),
      envMapIntensity: 0.55,
    }),
  )

  // 11. Boiling Acidic Melting Monster Sludge Material
  const meltSludge = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#3b0a10'),
      emissive: new THREE.Color('#4c070c'),
      emissiveIntensity: 0.5,
      roughness: 0.08,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      thickness: 0.9,
      attenuationColor: new THREE.Color('#a60d14'),
      envMapIntensity: 0.85,
    }),
  )

  return {
    wetTileFloor,
    iceWaterPuddle,
    matteRubberMat,
    peelingWall,
    bloodWall,
    ceilingTile,
    rustedMetal,
    darkWoodDoor,
    brassHandle,
    fenceMesh,
    asphaltWet,
    sssFlesh,
    meltSludge,
    dispose() {
      for (const d of disposables) d.dispose()
    },
  }
}
