// The panel with the sound, sections and tracks, swiped open and shut on a phone.
// Dev server on 5199; needs the sample tab. `node swipe.mjs [url]`
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? process.env.APP_URL ?? 'http://localhost:5199/'
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(url)
await page.waitForSelector('.library')
await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await page.waitForFunction(() => document.querySelector('.play') && !document.querySelector('.play').disabled, null, { timeout: 60000 })
await page.waitForTimeout(800)

const cdp = await context.newCDPSession(page)
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
/** A finger from one place to another; `hold` keeps it there before it lifts, `during` runs before that. */
async function swipe([x1, y1], [x2, y2], { hold = 0, during, steps = 10 } = {}) {
  await touch('touchStart', [[x1, y1]])
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', [[x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps]])
    await page.waitForTimeout(12)
  }
  await page.waitForTimeout(hold)
  const seen = await during?.()
  await touch('touchEnd', [])
  await page.waitForTimeout(400)
  return seen
}
const right = () => page.$eval('.sidebar', (e) => Math.round(e.getBoundingClientRect().right))
const isOpen = async () => (await page.$('.tracks-open')) !== null && (await page.isVisible('.sidebar')) && (await right()) > 250
const isShut = async () => (await page.$('.tracks-open')) === null && !(await page.isVisible('.sidebar')) && (await right()) <= 0
const tick = () => page.evaluate(() => window.__riffmaster.api().tickPosition)

const before = await tick()
const half = await swipe([120, 400], [270, 410], { hold: 150, during: right })
check('the panel follows the finger', Math.abs(half - 150) <= 3, `${half} px`)
check('a swipe to the right on the tab opens it', await isOpen())
check('and does not move the song or choose bars', (await tick()) === before && (await page.evaluate(() => window.__riffmaster.api().playbackRange)) === null)
await swipe([200, 400], [60, 405], { hold: 150 })
check('a swipe to the left on it closes it', await isShut())
await swipe([120, 400], [190, 400], { steps: 4 })
check('a short flick is enough', await isOpen())
await swipe([370, 400], [250, 400])
check('it closes from the tab beside it too', await isShut())
await swipe([120, 400], [170, 400], { hold: 200 })
check('moved a little and held, it goes back', await isShut())
await swipe([300, 400], [120, 400])
check('a swipe to the left on the tab does nothing', await isShut())

const scrolled = () => page.$eval('.viewport', (e) => e.scrollTop)
const top = await scrolled()
await swipe([150, 600], [190, 300])
check('a move up still scrolls the tab', (await isShut()) && (await scrolled()) > top + 100, `${top} → ${await scrolled()}`)

await touch('touchStart', [[150, 400]])
await touch('touchStart', [[150, 400], [200, 400]])
for (let i = 1; i <= 8; i++) await touch('touchMove', [[150 - i * 3, 400], [200 + i * 8, 400]])
await touch('touchEnd', [])
await page.waitForTimeout(800)
check('a pinch does not open it', await isShut())

await page.click('.tracks-toggle')
await page.waitForTimeout(400)
check('the button still opens it', await isOpen())
if (!(await page.isVisible('.master-volume'))) await page.click('.sound-settings > summary')
const slider = await page.$eval('.master-volume input', (e) => {
  const b = e.getBoundingClientRect()
  return [b.x, b.y + b.height / 2, b.width]
})
await swipe([slider[0] + slider[2] - 10, slider[1]], [slider[0] + 10, slider[1]])
check('a slider in it moves without closing it', await isOpen())
await swipe([200, 400], [60, 400])
await page.click('.tracks-toggle')
await page.waitForTimeout(400)
await swipe([150, 600], [140, 400])
check('the panel itself still scrolls', (await isOpen()) && (await page.$eval('.sidebar', (e) => e.scrollTop)) > 50)
await swipe([200, 400], [60, 400])

// Held sideways the tab itself scrolls sideways, back to its start first.
await page.setViewportSize({ width: 844, height: 390 })
await page.waitForTimeout(1500)
const left = () => page.$eval('.viewport', (e) => Math.round(e.scrollLeft))
await page.$eval('.viewport', (e) => { e.scrollLeft = 600 })
await page.waitForTimeout(200)
const from = await left()
await swipe([300, 200], [450, 200])
check('sideways, inside the tab it scrolls back', from > 0 && (await isShut()) && (await left()) < from, `${from} → ${await left()}`)
await page.$eval('.viewport', (e) => { e.scrollLeft = 0 })
await page.waitForTimeout(800)
await swipe([300, 200], [450, 200])
check('sideways, at its start it opens the panel', await isOpen())
await swipe([200, 200], [60, 200])
check('and closes', await isShut())

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
