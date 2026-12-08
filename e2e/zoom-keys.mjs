// Tab zoom (buttons, Ctrl and the wheel, a pinch), keyboard shortcuts and the
// tooltips that name them, and speeding up on each loop. Dev server on 5199; needs samples/californication.gp.
// `node zoom-keys.mjs [url]`
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? process.env.APP_URL ?? 'http://localhost:5199/'
const out = new URL('.', import.meta.url).pathname
const BAR = 3840
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const browser = await chromium.launch({
  executablePath: '/usr/bin/brave-browser',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const errors = []
const openSong = async (context, pickTrack = true) => {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(url)
  await page.waitForSelector('.library')
  await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
  await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
  if (pickTrack) await page.click('.track:nth-child(1) .track-name')
  await page.waitForTimeout(1200)
  return page
}
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const page = await openSong(context)
const api = (run, arg) => page.evaluate(run, arg)
const scale = () => api(() => window.__riffmaster.api().settings.display.scale)
const readout = () => page.textContent('.zoom-readout')
/** The bar at the top middle of the tab, and how far down the view it is. */
const topBar = () =>
  api(() => {
    const viewport = document.querySelector('.viewport')
    const score = document.querySelector('.score').getBoundingClientRect()
    const view = viewport.getBoundingClientRect()
    const x = view.left + view.width / 2 - score.left
    const y = view.top + 60 - score.top
    for (const line of window.__riffmaster.api().boundsLookup.staffSystems) {
      if (y > line.realBounds.y + line.realBounds.h) continue
      const bar = line.bars.find((b) => x <= b.realBounds.x + b.realBounds.w)
      return bar ? { bar: bar.index, offset: Math.round(score.top + bar.realBounds.y - view.top) } : null
    }
    return null
  })
/** Counts the times the tab is drawn, to wait for the next one. */
const countDrawing = () =>
  api(() => {
    window.__drawn = 0
    window.__riffmaster.api().postRenderFinished.on(() => window.__drawn++)
  })
const drawn = async () => {
  await page.waitForFunction(() => window.__drawn > 0 && !document.querySelector('.score-wrap').style.transform, null, { timeout: 10000 })
  await page.waitForTimeout(300)
  await api(() => { window.__drawn = 0 })
}

// Zoom with the buttons.
await countDrawing()
check('the size is shown on the tab', (await readout()) === '100%' && (await scale()) === 1, await readout())
await api(() => {
  const api = window.__riffmaster.api()
  const line = api.boundsLookup.staffSystems[4]
  document.querySelector('.viewport').scrollTop = line.realBounds.y
})
await page.waitForTimeout(300)
const before = await topBar()
await page.click('button[aria-label="Larger tab"]')
await drawn()
const after = await topBar()
check('+ draws the tab larger', (await readout()) === '110%' && Math.abs((await scale()) - 1.1) < 0.001, `${await readout()}, scale ${await scale()}`)
check('the bars in view stay in view', before && after && Math.abs(after.bar - before.bar) <= 1, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`)
await page.click('button[aria-label="Larger tab"]')
await drawn()
check('and larger again', (await readout()) === '125%')
await page.screenshot({ path: `${out}zoom-larger.png` })
await page.click('.zoom-readout')
await drawn()
check('the size can go back to the usual one', (await readout()) === '100%' && (await scale()) === 1)
for (let i = 0; i < 8; i++) await page.click('button[aria-label="Smaller tab"]').catch(() => {})
await drawn()
check('it stops at 50%', (await readout()) === '50%' && (await page.$eval('button[aria-label="Smaller tab"]', (e) => e.disabled)))
await page.screenshot({ path: `${out}zoom-smaller.png` })
await page.click('.zoom-readout')
await drawn()

// Ctrl and the wheel, as a trackpad pinch sends.
const middle = await api(() => {
  const r = document.querySelector('.viewport').getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})
await page.mouse.move(middle.x, middle.y)
await page.keyboard.down('Control')
await page.mouse.wheel(0, -120)
await page.mouse.wheel(0, -120)
await page.keyboard.up('Control')
await page.waitForTimeout(500)
await drawn()
const wheeled = await readout()
check('Ctrl and the wheel over the tab zoom the tab, not the page', parseInt(wheeled) > 100 && (await api(() => window.visualViewport.scale)) === 1, wheeled)
check('the size is remembered', (await api(() => JSON.parse(localStorage.getItem('riffmaster.prefs')).zoom)) === parseInt(wheeled) / 100)
await page.reload()
await page.waitForSelector('.library')
await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await page.waitForTimeout(800)
await countDrawing()
check('and comes back with the next song', (await readout()) === wheeled && Math.abs((await scale()) - parseInt(wheeled) / 100) < 0.001, `${await readout()}, scale ${await scale()}`)
await page.click('.zoom-readout')
await drawn()
await page.click('.track:nth-child(1) .track-name')
await page.waitForTimeout(800)

// Keyboard shortcuts.
const pressed = (selector) => page.$eval(selector, (e) => e.getAttribute('aria-pressed') === 'true')
const tick = () => api(() => window.__riffmaster.api().tickPosition)
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('l')
await page.waitForTimeout(150)
check('L turns Loop on', await pressed('button[title="Loop (L)"]'))
await page.keyboard.press('l')
await page.waitForTimeout(150)
check('and off', !(await pressed('button[title="Loop (L)"]')))
await page.keyboard.press('m')
await page.waitForTimeout(150)
check('M turns the metronome on', await pressed('button[title="Metronome (M)"]'))
await page.keyboard.press('m')
const countInTitle = () => page.getAttribute('button[title^="Count-in"]', 'title')
const titles = [await countInTitle()]
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('c')
  titles.push(await countInTitle())
}
check('C goes round the count-in choices', titles.join() === 'Count-in: off (C),Count-in: clicks (C),Count-in: the bar before (C),Count-in: off (C)', titles.join())
const percent = () => page.textContent('.tempo-percent')
await page.keyboard.press('=')
check('+ is faster', (await percent()) === '105%', await percent())
await page.keyboard.press('-')
await page.keyboard.press('-')
check('− is slower', (await percent()) === '95%', await percent())
await page.keyboard.press('0')
check('0 is the written tempo', (await percent()) === '100%')
await page.keyboard.press('ArrowRight')
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(300)
check('→ goes to the next bar', Math.abs((await tick()) - 2 * BAR) < 5, String(await tick()))
await page.keyboard.press('ArrowLeft')
await page.waitForTimeout(300)
check('← to the previous one', Math.abs((await tick()) - BAR) < 5, String(await tick()))
const sections = await api(() => [...document.querySelectorAll('.sections button, .section-list button')].length)
await page.keyboard.press('Shift+ArrowRight')
await page.waitForTimeout(300)
const nextSectionAt = await tick()
check('Shift → goes to the next section', sections === 0 || nextSectionAt > BAR, `${nextSectionAt}, ${sections} sections`)
await page.keyboard.press('Shift+ArrowLeft')
await page.waitForTimeout(300)
check('Shift ← back to the one before', sections === 0 || (await tick()) < nextSectionAt, String(await tick()))
await page.keyboard.press('ArrowRight')
await page.keyboard.press('End')
await page.keyboard.press('Home')
await page.waitForTimeout(300)
check('Home goes back to the start', (await tick()) < 5, String(await tick()))
await page.focus('.track-volume input, input[aria-label="Tempo"]')
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(200)
check('a focused slider keeps its arrows', (await tick()) < 5, String(await tick()))
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('Shift+Slash')
check('? lists the shortcuts', await page.waitForSelector('dialog[open].shortcuts-dialog', { timeout: 3000 }).then(() => true, () => false))
await page.screenshot({ path: `${out}shortcuts.png` })
await page.keyboard.press('l')
check('which takes the keys while open', !(await pressed('button[title="Loop (L)"]')))
await page.keyboard.press('Escape')
await page.waitForSelector('dialog[open]', { state: 'detached' })
await page.click('button[aria-label="Keyboard shortcuts"]')
check('the button in the top bar opens it too', await page.waitForSelector('dialog[open].shortcuts-dialog', { timeout: 3000 }).then(() => true, () => false))
await page.click('dialog[open] button:has-text("Done")')

// With a count-in, → while playing counts in again from the next bar.
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('c')
await page.keyboard.press('Space')
await page.waitForFunction(() => window.__riffmaster.api().tickPosition > 1200, null, { timeout: 8000 })
const playingBar = Math.floor((await tick()) / BAR)
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(300)
const held = []
for (let i = 0; i < 12; i++) {
  held.push(await tick())
  await page.waitForTimeout(120)
}
check('→ while playing with a count-in counts in at the next bar', held.every((t) => Math.abs(t - (playingBar + 1) * BAR) < 5), [...new Set(held)].join(', '))
await page.keyboard.press('Space')
await page.waitForFunction(() => window.__riffmaster.api().playerState !== 1, null, { timeout: 5000 })
await page.keyboard.press('c')
await page.keyboard.press('c')
check('and the count-in is off again', (await countInTitle()) === 'Count-in: off (C)')

// Faster on each loop: one bar, looping, from 80% up to 100% by 10%.
await api((bar) => { window.__riffmaster.api().playbackRange = { startTick: 4 * bar, endTick: 5 * bar } }, BAR)
await page.keyboard.press('Home')
await page.keyboard.press('l')
// The slider moved the tempo with its arrow above.
await page.keyboard.press('0')
for (let i = 0; i < 4; i++) await page.keyboard.press('-')
await page.click('.tempo-readout')
check('the tempo opens a menu', await page.isVisible('.tempo-menu'))
const desk = await page.evaluate(() => {
  const r = document.querySelector('.tempo-menu').getBoundingClientRect()
  const b = document.querySelector('.tempo-readout').getBoundingClientRect()
  return { width: Math.round(r.width), right: Math.round(r.right), bottom: Math.round(r.bottom), button: Math.round(b.top), screen: innerWidth }
})
check('above the tempo, at its own width', desk.width <= 320 && desk.right <= desk.screen && desk.bottom <= desk.button, JSON.stringify(desk))
await page.check('.tempo-ramp-on input')
await page.selectOption('.tempo-ramp-settings label:has-text("By") select', '0.1')
await page.selectOption('.tempo-ramp-settings label:has-text("Up to") select', '1')
await page.screenshot({ path: `${out}tempo-menu.png` })
await page.keyboard.press('Escape')
check('Escape closes it', !(await page.isVisible('.tempo-menu')))
check('the tempo shows it speeds up', (await page.$('.tempo-ramp-mark')) !== null)
check('the choice is remembered', await api(() => JSON.stringify(JSON.parse(localStorage.getItem('riffmaster.prefs')).ramp) === JSON.stringify({ on: true, step: 0.1, every: 1, upTo: 1 })))
await page.evaluate(() => { window.__finished = 0; window.__riffmaster.api().playerFinished.on(() => window.__finished++) })
check('it starts from 80%', (await percent()) === '80%', await percent())
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('Space')
const speeds = []
const t0 = Date.now()
while (Date.now() - t0 < 12000) {
  speeds.push(await percent())
  await page.waitForTimeout(250)
}
const seen = [...new Set(speeds)]
check('each pass is faster, up to the tempo chosen', seen.join() === '80%,90%,100%', `${seen.join()}; ${await api(() => window.__finished)} passes, looping ${await api(() => window.__riffmaster.api().isLooping)}`)
check('it goes on playing at that tempo', await api(() => window.__riffmaster.api().playerState === 1))
await page.keyboard.press('Space')
await page.waitForFunction(() => window.__riffmaster.api().playerState !== 1, null, { timeout: 5000 })
await page.keyboard.press('l')
await page.keyboard.press('-')
await page.click('.tempo-readout')
check('with Loop off it says so', ((await page.textContent('.tempo-ramp-note')) ?? '').includes('Loop'))
await page.click('.tempo-menu button:has-text("Written tempo")')
check('the written tempo is a click away', (await percent()) === '100%' && !(await page.isVisible('.tempo-menu')))
await page.click('.tempo-readout')
await page.uncheck('.tempo-ramp-on input')
await page.keyboard.press('Escape')
check('switched off, the mark goes', (await page.$('.tempo-ramp-mark')) === null)

// A pinch on a phone's tab.
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
const small = await openSong(phone, false)
const cdp = await phone.newCDPSession(small)
const box = await small.evaluate(() => {
  const r = document.querySelector('.viewport').getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})
const touch = (type, gap) =>
  cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x: box.x - gap, y: box.y, id: 1 }, { x: box.x + gap, y: box.y, id: 2 }],
  })
await touch('touchStart', 40)
for (let gap = 45; gap <= 80; gap += 5) await touch('touchMove', gap)
const stretched = await small.$eval('.score-wrap', (e) => e.style.transform)
await touch('touchEnd', 0)
await small.waitForFunction(() => !document.querySelector('.score-wrap').style.transform, null, { timeout: 10000 })
await small.waitForTimeout(400)
const pinched = await small.textContent('.zoom-readout')
check('a pinch stretches the tab while the fingers move', /scale\(1\.[5-9]/.test(stretched) || /scale\(2/.test(stretched), stretched)
check('and draws it at that size when they lift', parseInt(pinched) >= 150, pinched)
check('the page itself is not zoomed', (await small.evaluate(() => window.visualViewport.scale)) === 1)
await small.screenshot({ path: `${out}zoom-phone.png` })
check('the shortcuts button is not shown on a phone', !(await small.isVisible('button[aria-label="Keyboard shortcuts"]')), await small.evaluate(() => `hover none ${matchMedia('(hover: none)').matches}, coarse ${matchMedia('(pointer: coarse)').matches}`))
const fits = await small.evaluate(() => {
  const z = document.querySelector('.zoom').getBoundingClientRect()
  return z.right <= innerWidth && z.bottom <= document.querySelector('.transport').getBoundingClientRect().top
})
check('the size control fits on the phone, above the controls', fits)
await small.click('.tempo-readout')
const menu = await small.evaluate(() => {
  const r = document.querySelector('.tempo-menu').getBoundingClientRect()
  return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: innerWidth }
})
check('the tempo menu fits on the phone', menu.left >= 0 && menu.right <= menu.width && menu.top >= 0, JSON.stringify(menu))
await small.screenshot({ path: `${out}tempo-menu-phone.png` })

// The buttons' tooltips name their keys, the foot pedal's too.
const tips = await page.evaluate(() => {
  const title = (selector) => document.querySelector(selector)?.title ?? ''
  return {
    play: title('.transport .play'),
    restart: title('button[aria-label="Back to the start"]'),
    loop: title('button[aria-label="Loop"], .transport button[title^="Loop"]'),
    metronome: title('.transport button[title^="Metronome"]'),
    countIn: title('.count-in > .toggle'),
    slower: title('button[aria-label="Slower"]'),
    faster: title('button[aria-label="Faster"]'),
    tempo: title('.tempo-readout'),
    slider: title('input[aria-label="Tempo"]'),
    position: title('input[aria-label="Position"]'),
    sections: title('.sidebar-fold'),
    help: title('.shortcuts-button'),
  }
})
const has = (tip, ...keys) => keys.every((key) => tip.includes(key))
check(
  'the tooltips name the keys',
  has(tips.play, 'Space', 'Page Down') &&
    has(tips.restart, 'Home', 'R', 'Page Up') &&
    has(tips.loop, '(L)') &&
    has(tips.metronome, '(M)') &&
    has(tips.countIn, '(C)') &&
    has(tips.slower, '−') &&
    has(tips.faster, '+') &&
    has(tips.tempo, '(0)') &&
    has(tips.slider, '−', '+', '0') &&
    has(tips.position, '←', '→', 'Shift') &&
    has(tips.sections, 'Shift ←') &&
    has(tips.help, '?'),
  JSON.stringify(tips),
)

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
