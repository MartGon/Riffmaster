// Watches the beat cursor during the count-in of a practice take: it must
// stay on the first beat until the song itself starts, then move on.
import { chromium } from 'playwright-core'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const browser = await chromium.launch({
  executablePath: '/usr/bin/brave-browser',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] })
const page = await context.newPage()
await page.goto(APP)
await page.waitForSelector('.library')
await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await page.waitForSelector('.tracks .track', { timeout: 30000 })
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await page.click('.track:nth-child(5) .track-name')
await page.waitForTimeout(1500)
await page.click('button[title="Practice"]')
await page.waitForFunction(() => document.querySelector('.play[aria-label^="Start"]:not(:disabled)'), null, { timeout: 10000 })

const cursorX = () => page.evaluate(() => Math.round(document.querySelector('.at-cursor-beat')?.getBoundingClientRect().x ?? NaN))
const before = await cursorX()
await page.click('.play')
// One bar of count-in at 96 bpm: 2.5 s.
const during = []
const t0 = Date.now()
while (Date.now() - t0 < 2300) {
  during.push(await cursorX())
  await page.waitForTimeout(100)
}
await page.waitForTimeout(2000)
const after = await cursorX()
check('cursor stays on the first beat during the count-in', during.every((x) => x === before), `at ${before}, seen ${[...new Set(during)].join(', ')}`)
check('cursor moves once the song starts', after > before + 50, `${before} -> ${after}`)

// Play with a count-in, the tab drawn again during it (as when the window is
// resized): alphaTab then draws the cursor as playing, which must not set it off.
await page.click('.play')
await page.waitForFunction(() => window.__riffmaster.api().playerState !== 1, null, { timeout: 5000 })
await page.click('button[title="Practice"]')
if ((await page.getAttribute('button[title^="Count-in"]', 'title')) !== 'Count-in: clicks (C)') {
  await page.click('button[title^="Count-in"]')
  await page.click('.count-in-menu [role=radio]:has-text("Clicks")')
}
await page.click('button[aria-label="Back to the start"]')
await page.waitForTimeout(500)
const start = await cursorX()
await page.click('.play')
await page.waitForTimeout(600)
await page.evaluate(() => window.__riffmaster.api().render())
const redrawn = []
const t1 = Date.now()
while (Date.now() - t1 < 1600) {
  redrawn.push(await cursorX())
  await page.waitForTimeout(100)
}
await page.waitForTimeout(2000)
const later = await cursorX()
check('cursor stays through a count-in when the tab is drawn again', redrawn.every((x) => x === start), `at ${start}, seen ${[...new Set(redrawn)].join(', ')}`)
check('and moves once the song starts', later > start + 50, `${start} -> ${later}`)
await browser.close()
process.exit(results.every(Boolean) ? 0 : 1)
