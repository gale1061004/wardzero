// End-to-end smoke test for 제0병동: 사일런스 (Ward Zero: Silence).
// Requires dist/ from `pnpm build`. Serves via the managed asset Vite config so
// `/manus-storage/public/game/sha256/...` assets load identically to Preview & production.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })
const snap = (page, file) => page.screenshot({ path: `${out}/${file}`, animations: 'disabled', timeout: 120_000 })

const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--config',
    'scripts/manus-game-assets/vite.config.mjs',
    '--port',
    String(port),
    '--strictPort',
    '--host',
    '127.0.0.1',
  ],
  { stdio: 'ignore', detached: false },
)

let browser
const guard = setTimeout(() => fail('timed out'), 300_000)

function cleanup() {
  clearTimeout(guard)
  try { server.kill('SIGTERM') } catch {}
}
async function fail(msg) {
  console.error(`smoke: FAIL — ${msg}`)
  await browser?.close().catch(() => {})
  cleanup()
  process.exit(1)
}

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error('preview server did not start')
}

async function openGame(context, errors) {
  const page = await context.newPage()
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', e => errors.push(String(e)))
  page.on('response', r => {
    // Allow graceful fallback if standalone preview lacks live /api backend
    if (r.status() >= 400 && !r.url().includes('/api/leaderboard')) {
      errors.push(`HTTP ${r.status()} ${r.url()}`)
    }
  })
  await page.goto(url)
  await page.waitForSelector('[data-screen="title"].is-active', { timeout: 45_000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    if (document.documentElement.lang !== 'ko-KR') {
      throw new Error(`Expected lang="ko-KR", got "${document.documentElement.lang}"`)
    }
    const title = document.querySelector('.logo-text')?.textContent?.trim() ?? ''
    if (!title.includes('제0병동')) {
      throw new Error(`Unexpected Korean title text: "${title}"`)
    }
    if (![...document.fonts].some(face => face.family.replaceAll('"', '').replaceAll("'", '') === 'ManusCC0' && face.status === 'loaded')) {
      throw new Error('Bundled ManusCC0 font did not load')
    }
  })
  // Wait for Highest-Quality rigged character & hospital prop GLBs to finish attaching
  await page.waitForFunction(() => Boolean(window.__game?.assetsReady), null, { timeout: 30_000 })
  await page.waitForTimeout(300)
  return page
}

const state = page => page.evaluate(() => {
  const { game } = window.__game
  const p = game['player'].root.position
  return { mode: game.mode, run: game.run, pos: { x: p.x, y: p.y, z: p.z }, fov: game['cam'].camera.fov }
})

const MOVE_MIN_FORWARD_M = 1.4
const MOVE_MIN_RIGHT_M = 1.2
const MOVE_MAX_CROSS_RATIO = 0.5

const probeMotion = (page, ref) => page.evaluate(ref => {
  const { game } = window.__game
  const cam = game.camera
  cam.updateMatrixWorld(true)
  const pos = game['player'].root.position
  const f = cam.getWorldDirection(new cam.position.constructor())
  const len = Math.hypot(f.x, f.z) || 1
  const fwd = { x: f.x / len, z: f.z / len }
  const at = { x: pos.x, y: pos.y, z: pos.z }
  return { at, fwd, right: { x: -fwd.z, z: fwd.x }, mode: game.mode, elapsed: game.run.elapsed, ref: ref ?? at }
}, ref)

const waitForSimulation = (page, elapsed, ms) => page.waitForFunction(({ elapsed, ms }) => {
  const { game } = window.__game
  return game.mode !== 'playing' || game.run.elapsed >= elapsed + ms / 1000
}, { elapsed, ms }, { timeout: 12_000 })

async function measureHold(page, key, ms) {
  const start = await probeMotion(page)
  await page.keyboard.down(key)
  try {
    await waitForSimulation(page, start.elapsed, ms)
  } finally {
    await page.keyboard.up(key)
  }
  await page.waitForTimeout(150)
  const end = await probeMotion(page, start.at)
  if (end.mode !== 'playing') {
    throw new Error(`${key} movement probe exited playing mode: ${end.mode}`)
  }
  const d = { x: end.at.x - start.at.x, z: end.at.z - start.at.z }
  const forward = d.x * start.fwd.x + d.z * start.fwd.z
  const right = d.x * start.right.x + d.z * start.right.z
  return { forward, right }
}

async function assertFirstPersonMovement(page) {
  const fw = await measureHold(page, 'KeyW', 600)
  if (fw.forward < MOVE_MIN_FORWARD_M || Math.abs(fw.right) > MOVE_MAX_CROSS_RATIO * fw.forward) {
    throw new Error(`W movement failed: forward=${fw.forward.toFixed(2)}m right=${fw.right.toFixed(2)}m`)
  }
  const rt = await measureHold(page, 'KeyD', 500)
  if (rt.right < MOVE_MIN_RIGHT_M || Math.abs(rt.forward) > MOVE_MAX_CROSS_RATIO * rt.right) {
    throw new Error(`D movement failed: right=${rt.right.toFixed(2)}m forward=${rt.forward.toFixed(2)}m`)
  }
  console.log(`smoke: FP movement ok — W ${fw.forward.toFixed(2)}m, D ${rt.right.toFixed(2)}m`)
}

async function assertPcTransparentHud(page) {
  const opacities = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.pc-transparent')]
    return els.map(el => ({
      cls: el.className,
      opacity: parseFloat(getComputedStyle(el).opacity),
      screen: document.getElementById('ui')?.dataset.activeScreen,
    }))
  })
  if (!opacities.length) throw new Error('No .pc-transparent controls found on PC HUD')
  for (const item of opacities) {
    if (item.screen !== 'hud') throw new Error(`Expected data-active-screen="hud", got "${item.screen}"`)
    if (item.opacity > 0.35) throw new Error(`PC HUD element ${item.cls} is not transparent during gameplay (opacity=${item.opacity})`)
  }
  console.log(`smoke: PC transparent HUD ok (${opacities.map(o => o.opacity.toFixed(2)).join(', ')})`)
}

async function assertHudLayout(page, label) {
  const issues = await page.evaluate(selectors => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const boxes = []
    const problems = []
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (!el || el.hidden) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
        problems.push(`${sel} clipped outside ${vw}x${vh}: [${r.left.toFixed(0)},${r.top.toFixed(0)},${r.right.toFixed(0)},${r.bottom.toFixed(0)}]`)
      }
      boxes.push({ sel, r })
    }
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i].r, b = boxes[j].r
        if (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1) {
          problems.push(`${boxes[i].sel} overlaps ${boxes[j].sel}`)
        }
      }
    }
    return problems
  }, [
    '.hud-top-left',
    '.hud-top-center',
    '.hud-top-right',
    '.touch-interact',
    '.touch-sprint',
    '.touch-flash',
    '.touch-vision',
    '.touch-breath',
    '.hint.is-active',
  ])
  if (issues.length) throw new Error(`${label} HUD layout failed:\n  ${issues.join('\n  ')}`)
}

async function assertModalFits(page, screenSelector, label) {
  const issues = await page.evaluate(sel => {
    const modal = document.querySelector(`${sel} .modal`)
    if (!modal) return [`missing modal for ${sel}`]
    const r = modal.getBoundingClientRect()
    const problems = []
    if (modal.scrollWidth > modal.clientWidth + 1) problems.push(`horizontal overflow (${modal.scrollWidth} > ${modal.clientWidth})`)
    if (r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) {
      problems.push(`modal clipped outside ${window.innerWidth}x${window.innerHeight}`)
    }
    return problems
  }, screenSelector)
  if (issues.length) throw new Error(`${label} modal failed:\n  ${issues.join('\n  ')}`)
}

async function stickState(page) {
  return page.evaluate(() => {
    const el = document.querySelector('.touch-stick')
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return { active: el.classList.contains('is-active'), opacity: parseFloat(cs.opacity), cx: r.left + r.width / 2, cy: r.top + r.height / 2 }
  })
}

async function verifyTouchDrag(page, startX, startY, endX, endY, label) {
  const idle = await stickState(page)
  if (idle.active || idle.opacity > 0.01) throw new Error(`${label}: touch stick visible at rest (${JSON.stringify(idle)})`)
  const before = await state(page)
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y: startY, id: 1 }] })
    await page.waitForFunction(() => {
      const el = document.querySelector('.touch-stick')
      return Boolean(el && el.classList.contains('is-active'))
    }, null, { timeout: 2000 })
    const active = await stickState(page)
    if (!active.active) throw new Error(`${label}: touch stick did not appear on hold`)
    for (let step = 1; step <= 4; step += 1) {
      const t = step / 4
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: startX + (endX - startX) * t, y: startY + (endY - startY) * t, id: 1 }],
      })
      await page.waitForTimeout(45)
    }
    await page.waitForTimeout(650)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForFunction(() => {
      const el = document.querySelector('.touch-stick')
      return Boolean(el && !el.classList.contains('is-active'))
    }, null, { timeout: 2000 })
  } finally {
    await cdp.detach()
  }
  const after = await state(page)
  const moved = Math.hypot(after.pos.x - before.pos.x, after.pos.z - before.pos.z)
  if (moved < 0.8) throw new Error(`${label}: touch drag barely moved player (${moved.toFixed(2)} m)`)
  console.log(`smoke: ${label} touch drag moved ${moved.toFixed(1)} m (FOV ${after.fov.toFixed(1)}°)`)
}

try {
  await waitForServer()
  const args = ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader']
  const executablePath = process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
  browser = await chromium.launch(executablePath ? { args, executablePath } : { args, channel: 'chrome' })
  const errors = []

  // 1. Desktop Korean Title + Room Lobby + PC Gameplay + Transparent HUD + Pause/Settings/Climax/Results
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ko-KR' })
  const page = await openGame(desktop, errors)
  await snap(page, '01-title-ko.png')

  // Room Lobby check (visible room list + room creation)
  await page.click('[data-action="lobby"]')
  await page.waitForSelector('[data-screen="lobby"].is-active')
  await page.waitForTimeout(350)
  const roomCount = await page.locator('.room-list .room-item').count()
  if (roomCount < 3) throw new Error(`Expected >= 3 rooms in lobby list, got ${roomCount}`)
  await assertModalFits(page, '[data-screen="lobby"]', 'desktop-lobby')
  await snap(page, '02-lobby-rooms.png')

  // Join an existing room straight into gameplay
  await page.click('.room-list .room-item:first-child button')
  await page.waitForSelector('[data-screen="hud"].is-active')
  await page.waitForTimeout(500)

  // Move mouse to center so no .pc-transparent element is hovered
  await page.mouse.move(640, 360)
  await page.waitForTimeout(300)
  await assertPcTransparentHud(page)
  await assertFirstPersonMovement(page)
  await snap(page, '03-pc-gameplay-transparent.png')

  // Pause & Settings
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  await page.waitForTimeout(350)
  await snap(page, '04-pause.png')
  await page.click('[data-screen="pause"] [data-action="settings"]')
  await page.waitForSelector('[data-screen="settings"].is-active')
  await page.waitForTimeout(350)
  await assertModalFits(page, '[data-screen="settings"]', 'desktop-settings')
  await snap(page, '05-settings.png')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-screen="pause"].is-active')
  if ((await state(page)).mode !== 'paused') throw new Error('leaving Settings with Escape resumed the run')

  // Trigger Escape Climax by activating all 3 emergency generators through real world interaction
  await page.evaluate(() => {
    const { game, ui } = window.__game
    game.resume()
    ui.show('hud')
    const pressInteract = () => {
      game['input']['pressed_'].add('interact')
      game.step(1 / 60)
    }
    for (const gen of game['world'].generators) {
      game['player'].teleport({ x: gen.pos.x, y: 0, z: gen.pos.z })
      pressInteract()
    }
    // Position player in main crimson spine looking straight down toward the towering climax Stalker
    game['player'].teleport({ x: 0, y: 0, z: 3.5 })
    game['stalker'].root.position.set(0, 0, -2.5)
    game['stalker'].root.rotation.y = 0
    game['cam'].yaw = 0
    game['cam'].pitch = 0.05
    // Keep the showcase frame stable while software WebGL captures the high-detail climax.
    game.pause()
  })
  await page.waitForTimeout(500)
  const climaxState = await state(page)
  if (climaxState.run.escapeStage !== 'climax') {
    throw new Error(`Expected Escape Climax after 3 generators, got ${climaxState.run.escapeStage}`)
  }
  await snap(page, '06-climax-escape.png')

  // Climb perimeter fence to trigger melting monster & side-mirror ending cinematic -> advance to Victory Results
  await page.evaluate(() => {
    const { game } = window.__game
    game.resume()
    const fence = game['world'].fencePos
    game['player'].teleport({ x: fence.x, y: 0, z: fence.z + 1.2 })
    game['input']['pressed_'].add('interact')
    game.step(1 / 60)
    // Step into mid-melt phase (~3.8s into fence_escape: fence climbed, monster liquefying behind bars)
    for (let i = 0; i < 115; i += 1) game['cinematics'].update(1 / 30, game['cam'], game['renderer'].gl)
  })
  await page.waitForTimeout(300)
  await snap(page, '07-escape-melt-cinema.png')
  // Advance past melting into the getaway van side-mirror cinematic!
  await page.evaluate(() => {
    const { game } = window.__game
    // Step ~4.2s further into the live 3D getaway car side-mirror receding hospital shot!
    for (let i = 0; i < 130; i += 1) game['cinematics'].update(1 / 30, game['cam'], game['renderer'].gl)
  })
  await page.waitForTimeout(300)
  await snap(page, '08-side-mirror-ending.png')
  // Finish cinematic cleanly to open Results
  await page.evaluate(() => {
    const { game } = window.__game
    // Advance the director itself; game.step intentionally pauses simulation while a cinematic is active.
    if (game['cinematics'].active) game['cinematics'].update(3, game['cam'], game['renderer'].gl)
  })
  await page.waitForSelector('[data-screen="results"].is-active', { timeout: 10_000 })
  await page.waitForTimeout(1200)
  await snap(page, '09-results.png')
  const done = await state(page)
  if (done.run.phase !== 'won') throw new Error(`Expected won run, got ${done.run.phase}`)
  console.log(`smoke: Escape Climax -> Melt -> Side-Mirror -> Victory Results ok (score ${done.run.score})`)
  await desktop.close()

  // 2. Mobile Portrait (390×844)
  const portrait = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ko-KR',
  })
  const portraitPage = await openGame(portrait, errors)
  await portraitPage.tap('[data-action="play"]')
  await portraitPage.waitForSelector('[data-screen="hud"].is-active')
  await portraitPage.waitForTimeout(600)
  await assertHudLayout(portraitPage, 'phone-portrait')
  await snap(portraitPage, '10-phone-portrait-hud.png')
  await verifyTouchDrag(portraitPage, 90, 620, 90, 560, 'phone-portrait')
  await portraitPage.tap('.hud-pause')
  await portraitPage.waitForSelector('[data-screen="pause"].is-active')
  await portraitPage.tap('[data-screen="pause"] [data-action="settings"]')
  await portraitPage.waitForSelector('[data-screen="settings"].is-active')
  await portraitPage.waitForTimeout(350)
  await assertModalFits(portraitPage, '[data-screen="settings"]', 'phone-portrait-settings')
  await snap(portraitPage, '11-phone-portrait-settings.png')
  await portrait.close()

  // 3. Mobile Landscape (844×390)
  const landscape = await browser.newContext({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ko-KR',
  })
  const landscapePage = await openGame(landscape, errors)
  await landscapePage.tap('[data-action="play"]')
  await landscapePage.waitForSelector('[data-screen="hud"].is-active')
  await landscapePage.waitForTimeout(600)
  const landscapeIdle = await stickState(landscapePage)
  if (landscapeIdle.active || landscapeIdle.opacity > 0.01) {
    throw new Error(`phone-landscape: touch stick visible at rest (${JSON.stringify(landscapeIdle)})`)
  }
  await assertHudLayout(landscapePage, 'phone-landscape')
  await snap(landscapePage, '12-phone-landscape-hud.png')
  await landscape.close()

  if (errors.length) throw new Error(`console/HTTP errors:\n  ${errors.join('\n  ')}`)
  await browser.close()
  cleanup()
  console.log(`smoke: OK — all 12 screenshots saved in ${out}/`)
} catch (err) {
  await fail(err?.message ?? String(err))
}
