// What Play does: plays the song, or with Practice on starts and stops a take, the speed
// trainer or wait mode. The settings stay out of the way. Fake microphone, dev server on 5199.
// `node practice-button.mjs [url]`
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? 'http://localhost:5199/'
const out = new URL('.', import.meta.url).pathname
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
const errors = []
const ready = (page) => page.waitForFunction(() => document.querySelector('.play') && !document.querySelector('.play').disabled, null, { timeout: 60000 })
const openExercise = async (context) => {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(url)
  await page.waitForSelector('.library')
  await page.click('button:has-text("Exercises")')
  await page.click('dialog[open] button.primary')
  await page.waitForSelector('.play')
  await ready(page)
  return page
}
const label = (page) => page.getAttribute('.play', 'aria-label')
const until = (page, name) =>
  page.waitForFunction((name) => document.querySelector('.play')?.ariaLabel === name && !document.querySelector('.play').disabled, name, { timeout: 8000 }).then(() => true, () => false)
const way = (page, name) => page.click(`.practice-ways button[aria-label="${name}"]`)
const height = (page) => page.$eval('.practice', (e) => Math.round(e.getBoundingClientRect().height))

const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] })
const page = await openExercise(context)
await page.click('.play')
check('Practice off: Play plays the song', (await until(page, 'Pause')) && (await page.$('.practice')) === null)
await page.click('.play')
await until(page, 'Play')

await page.click('button[title="Practice"]')
check('Practice on: Play says it starts practice', await until(page, 'Start practice'))
check('the settings are hidden', (await page.$('.practice select')) === null)
const idle = await height(page)
check('the panel is one line', idle < 70, `${idle} px`)
check('there is no second start button', (await page.$('.practice .button.primary')) === null)
await page.click('button[aria-label="Practice settings"]')
check('Settings shows them', (await page.$$('.practice select')).length === 5)
await page.click('.play')
check('Play starts a take', await until(page, 'Stop practice'))
await page.waitForSelector('.practice-live')
check('during it the settings and their button are gone', (await page.$('.practice select')) === null && (await page.$('button[aria-label="Practice settings"]')) === null)
check('the panel keeps its height, so the tab does not jump', (await height(page)) === idle, `${idle} -> ${await height(page)}`)
await page.screenshot({ path: `${out}practice-button-take.png` })
check('the other controls wait', await page.$eval('.seek input', (e) => e.disabled))
await page.click('.play')
check('Play stops it', await until(page, 'Start practice'))
check('the settings stay away from the result', (await page.$('.practice select')) === null)

await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('Space')
check('Space starts a take', await until(page, 'Stop practice'))
await page.waitForTimeout(800)
await page.keyboard.press('Space')
check('Space stops it', await until(page, 'Start practice'))

await way(page, 'Wait mode')
check('wait mode: Play says so', (await label(page)) === 'Start wait mode')
await page.click('.play')
check('wait mode: Play starts it', await page.waitForSelector('.wait-status', { timeout: 8000 }).then(() => true, () => false))
check('wait mode: Skip note is at hand', (await page.$('.practice button:has-text("Skip note")')) !== null)
await page.click('.play')
check('wait mode: Play stops it', await until(page, 'Start wait mode'))

await way(page, 'Speed trainer')
check('the trainer explains itself', /The trainer/.test(await page.textContent('.practice')))
await page.click('.play')
check('trainer: Play starts it', await until(page, 'Stop trainer'))
await page.click('.play')
check('trainer: Play stops it', await until(page, 'Start speed trainer'))

// Measuring the delay is stopped where it was started.
await page.click('button[aria-label="Practice settings"]')
await page.click('button:has-text("Measure delay")')
await page.waitForSelector('button:has-text("Stop measuring")')
check('measuring: Play waits', await page.$eval('.play', (e) => e.disabled))
await page.waitForTimeout(500)
await page.keyboard.press('Escape')
await page.evaluate(() => document.activeElement?.blur())
await page.keyboard.press('Space')
await page.waitForTimeout(300)
check('measuring: Space does nothing', (await page.$('button:has-text("Stop measuring")')) !== null)
await page.click('button:has-text("Stop measuring")')
check('measuring: stopped, Play is back', await until(page, 'Start speed trainer'))

// Turned on while the song plays, Play pauses it first.
await page.click('button[title="Practice"]')
await page.click('.play')
await until(page, 'Pause')
await page.click('button[title="Practice"]')
await page.waitForSelector('.practice-ways')
check('turned on while playing, Play still pauses', await until(page, 'Pause'))
await page.click('.play')
check('and then starts the choice made before', await until(page, 'Start speed trainer'))
await page.click('button[title="Practice"]')
check('turned off, Play plays', (await until(page, 'Play')) && (await page.$('.practice')) === null)

// Remembered, and read from what an earlier version stored.
await page.evaluate(() => localStorage.setItem('riffmaster.practice', JSON.stringify({ trainer: { enabled: true, threshold: 0.8, step: 0.1 } })))
await page.reload()
await page.waitForSelector('.songs .song-row')
await page.click('.songs .song-row button')
await ready(page)
await page.click('button[title="Practice"]')
check('a trainer left on in an earlier version is still chosen', await until(page, 'Start speed trainer'))
await way(page, 'Wait mode')
await page.reload()
await page.waitForSelector('.songs .song-row')
await page.click('.songs .song-row button')
await ready(page)
await page.click('button[title="Practice"]')
check('the choice is remembered', await until(page, 'Start wait mode'))

for (const width of [1280, 1024, 800, 480, 390, 360, 320]) {
  await page.setViewportSize({ width, height: 800 })
  await page.waitForTimeout(250)
  const fit = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.practice-main .toggle')].map((e) => e.getBoundingClientRect())
    return { wide: document.documentElement.scrollWidth <= innerWidth, line: buttons.every((b) => Math.abs(b.top - buttons[0].top) < 8), height: Math.round(document.querySelector('.transport').getBoundingClientRect().height) }
  })
  check(`at ${width} px the panel is one line and nothing sticks out`, fit.wide && fit.line, JSON.stringify(fit))
}
await context.close()

// Without a microphone.
const refused = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await refused.addInitScript(() => {
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = (wanted) => (window.__refuse ? Promise.reject(new DOMException('no', 'NotAllowedError')) : window.__hold ? new Promise(() => {}) : open(wanted))
})
const silent = await openExercise(refused)
await silent.evaluate(() => { window.__hold = true })
await silent.click('button[title="Practice"]')
await silent.waitForSelector('text=Waiting for the microphone')
check('while the microphone is asked for, Play waits', await silent.$eval('.play', (e) => e.disabled))
await silent.click('button[title="Practice"]')
check('turned off again, Play plays', await until(silent, 'Play'))
await silent.evaluate(() => { window.__hold = false; window.__refuse = true })
await silent.click('button[title="Practice"]')
await silent.waitForSelector('.practice [role="alert"]')
check('refused, Play just plays', (await until(silent, 'Play')) && /just plays the song/.test(await silent.textContent('.practice')))
await silent.click('.play')
check('it does', await until(silent, 'Pause'))
await silent.click('.play')
await until(silent, 'Play')
await silent.evaluate(() => { window.__refuse = false })
await silent.click('button:has-text("Try again")')
check('Try again, allowed: Play starts practice', (await until(silent, 'Start practice')) && (await silent.$('.practice [role="alert"]')) === null)

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
