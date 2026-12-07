// A click on another bar while the song plays with a count-in: it starts again
// from that bar's first beat, counted in again. Without a count-in it plays on
// from the beat clicked, as before.
// Dev server on 5199; needs samples/californication.gp. `node countin-click.mjs`
import { chromium } from 'playwright-core'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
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
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(APP)
await page.waitForSelector('.library')
await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await page.click('.track:nth-child(1) .track-name')
await page.waitForTimeout(1200)

const tick = () => page.evaluate(() => window.__riffmaster.api().tickPosition)
const playing = () => page.evaluate(() => window.__riffmaster.api().playerState === 1)
const countIn = async (name) => {
  await page.click('button[title^="Count-in"]')
  await page.click(`.count-in-menu [role=radio]:has-text("${name}")`)
}
/** Clicks beat `beat` of bar `bar` (from 0) in the tab. */
const clickBeat = async (bar, beat) => {
  const point = await page.evaluate(({ bar, beat }) => {
    const api = window.__riffmaster.api()
    const beats = api.tracks[0].staves[0].bars[bar].voices[0].beats
    const found = beats[Math.min(beat, beats.length - 1)]
    const bounds = api.renderer.boundsLookup.findBeat(found)
    const surface = document.querySelector('.at-surface')
    const rect = surface.getBoundingClientRect()
    const box = bounds.visualBounds
    return { x: rect.left + box.x + box.w / 2, y: rect.top + box.y + box.h / 2 }
  }, { bar, beat })
  await page.mouse.click(point.x, point.y)
}
/** Positions over `ms`, every 100 ms. */
const watch = async (ms) => {
  const seen = []
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    seen.push(await tick())
    await page.waitForTimeout(100)
  }
  return seen
}
const stop = async () => {
  if (await playing()) await page.click('.play')
  await page.waitForFunction(() => window.__riffmaster.api().playerState !== 1, null, { timeout: 5000 })
  await page.click('button[aria-label="Back to the start"]')
  await page.waitForTimeout(400)
}

// With clicks: one bar of count-in at 96 bpm is 2.5 s.
await countIn('Clicks')
await page.click('.play')
await page.waitForFunction((bar) => window.__riffmaster.api().tickPosition > bar, BAR / 2, { timeout: 8000 })
await page.waitForTimeout(500)
await clickBeat(5, 1)
await page.waitForTimeout(300)
const held = await watch(1800)
const at = 5 * BAR
check('a click on another bar goes to its first beat', Math.abs(held[0] - at) < 5, String(held[0]))
check('and holds there through a new count-in', held.every((t) => Math.abs(t - at) < 5), [...new Set(held)].join(', '))
check('the song still plays', await playing())
await page.waitForFunction((at) => window.__riffmaster.api().tickPosition > at + 400, at, { timeout: 4000 }).catch(() => {})
const goneOn = await tick()
check('then goes on from that bar', goneOn > at + 400 && goneOn < at + BAR * 2, String(goneOn))

// During the count-in itself, a click starts it over from the bar clicked.
await clickBeat(8, 2)
await page.waitForTimeout(1000)
await clickBeat(3, 1)
await page.waitForTimeout(300)
const recounted = await watch(1800)
check('a click during a count-in counts in again from that bar', recounted.every((t) => Math.abs(t - 3 * BAR) < 5), [...new Set(recounted)].join(', '))
await page.waitForFunction((at) => window.__riffmaster.api().tickPosition > at + 400, 3 * BAR, { timeout: 4000 }).catch(() => {})
check('and the song plays on from there', (await tick()) > 3 * BAR + 400 && (await playing()))
await stop()

// Without a count-in a click moves the position and playing goes straight on.
await countIn('Off')
await page.click('.play')
await page.waitForFunction(() => window.__riffmaster.api().tickPosition > 960, null, { timeout: 8000 })
await clickBeat(5, 1)
await page.waitForTimeout(600)
const plain = await tick()
check('without a count-in, it plays on from the beat clicked', plain > 5 * BAR + 100 && plain < 6 * BAR + 960 && (await playing()), String(plain))
await stop()

// The bar before, bars 9 to 12 selected. A click drops the selection, as it
// always has; the bar clicked is then counted in with clicks.
const sel = 8 * BAR
const end = 12 * BAR
await page.evaluate(({ sel, end }) => { window.__riffmaster.api().playbackRange = { startTick: sel, endTick: end } }, { sel, end })
await page.waitForTimeout(300)
await countIn('The bar before')
await page.click('.play')
await page.waitForTimeout(700)
const early = await tick()
check('Play runs up from the bar before the selection', early >= sel - BAR && early < sel, String(early))
await page.waitForFunction((sel) => window.__riffmaster.api().tickPosition > sel + 960, sel, { timeout: 8000 })
await clickBeat(10, 1)
await page.waitForTimeout(300)
const inside = await watch(1800)
check('a click on a bar counts in with clicks from it', inside.every((t) => Math.abs(t - 10 * BAR) < 5), [...new Set(inside)].join(', '))
check('the selection is dropped, as by any click', (await page.evaluate(() => window.__riffmaster.range())) === null)
await page.waitForFunction((at) => window.__riffmaster.api().tickPosition > at + 400, 10 * BAR, { timeout: 4000 }).catch(() => {})
check('then goes on', (await tick()) > 10 * BAR + 400 && (await playing()))
await stop()

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
