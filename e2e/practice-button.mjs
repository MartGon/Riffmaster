// What Play does: plays the song, or with Practice on starts and stops a take, the speed
// trainer or wait mode. The settings stay out of the way. Fake microphone, dev server on 5199.
// `node practice-button.mjs [url]`
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? process.env.APP_URL ?? 'http://localhost:5199/'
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
  await page.click('.action-menu button:has-text("Exercises")')
  await page.click('.action-menu-list button:has-text("Scales and drills")')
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
const labels = await page.$$eval('.practice .field > span:first-child', (all) => all.map((e) => e.textContent).join())
check('Settings shows them', labels === 'Input,Delay,Timing,Listen for,Move up at,Raise tempo by', labels)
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

await way(page, 'Wait mode')
await page.keyboard.press('Space')
check('Space plays right after a way is clicked, and leaves the way alone', await page.waitForSelector('.wait-status', { timeout: 8000 }).then(() => true, () => false))
await page.keyboard.press('Space')
await until(page, 'Start wait mode')
await way(page, 'Play along')
await page.click('button[title="Practice"]')
await page.waitForSelector('.practice', { state: 'detached' })
await page.click('button[title="Practice"]')
await until(page, 'Start practice')
await page.keyboard.press('Space')
check('and right after Practice is clicked', await until(page, 'Stop practice'))
await page.waitForTimeout(500)
await page.keyboard.press('Space')
await until(page, 'Start practice')
await page.click('button[title="Practice"]')
await page.click('button[title="Edit"]')
await page.click('button[title="Edit"]')
await page.keyboard.press('Space')
check('and right after the editor is closed', (await until(page, 'Pause')) && (await page.getAttribute('button[title="Edit"]', 'aria-pressed')) === 'false')
await page.keyboard.press('Space')
await until(page, 'Play')
await page.click('button[title="Practice"]')
await until(page, 'Start practice')
// Reached with the keyboard, a button keeps Space for itself.
await page.focus('.practice-ways button[aria-label="Play along"]')
await page.keyboard.press('Tab')
await page.keyboard.press('Space')
check('a button reached with Tab is pressed by Space', await until(page, 'Start speed trainer'))
await way(page, 'Play along')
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
await page.focus('.practice button:has-text("Skip note")')
await page.click('.practice button:has-text("Skip note")')
for (let i = 0; i < 300 && (await page.$('.wait-status')); i++) await page.keyboard.press('Enter')
check('wait mode: skipped to the end, the keyboard stays in the panel', await page.evaluate(() => document.activeElement?.matches('.practice')))
await page.click('.practice-results button[aria-label="Clear results"]')
await page.click('.play')
await page.waitForSelector('.wait-status')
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
check('measuring: Play stops it', await until(page, 'Stop measuring'))
await page.waitForTimeout(500)
await page.click('button[aria-label="Practice settings"]')
check('measuring: even with Settings closed', (await label(page)) === 'Stop measuring')
await page.click('.play')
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

// With Practice on, what cannot be scored is still played.
const two = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] })
const page2 = await two.newPage()
page2.on('pageerror', (e) => errors.push(String(e)))
await page2.goto(url)
await page2.waitForSelector('.library')
await page2.setInputFiles('input[type=file]', new URL('formats/guitarpro7-drum-tabs.gp', import.meta.url).pathname)
await page2.waitForSelector('.play')
await ready(page2)
await page2.click('button[title="Practice"]')
await page2.waitForSelector('.practice')
await page2.waitForTimeout(800)
check('drums: Play plays, and the panel says why', (await label(page2)) === 'Play' && /just plays the song/.test(await page2.textContent('.practice')))
await page2.click('.play')
check('drums: it plays', await until(page2, 'Pause'))
await page2.click('.play')
await two.close()
const three = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] })
const tab = await openExercise(three)
await tab.evaluate(() => {
  // A bar without notes, as in a rest.
  const api = window.__riffmaster.api()
  for (const beat of api.score.tracks[0].staves[0].bars[0].voices[0].beats) for (const note of [...beat.notes]) beat.removeNote(note)
  const { start, end } = api.tickCache.masterBars[0]
  const range = { startTick: start, endTick: end }
  api.playbackRange = range
})
await tab.click('button[title="Practice"]')
await until(tab, 'Start practice')
await tab.click('.play')
check('nothing to score: it plays, and says so', (await until(tab, 'Pause')) && /no notes to score/.test(await tab.textContent('.practice')))
await tab.click('.play')
await until(tab, 'Start practice')
// The same in wait mode.
await way(tab, 'Wait mode')
await tab.click('.play')
check('nothing to wait for: it plays, and says so', (await until(tab, 'Pause')) && /no notes to wait for/.test(await tab.textContent('.practice')))
await tab.click('.play')
await until(tab, 'Start wait mode')
await way(tab, 'Play along')
// The browser does not let the choice be stored.
await tab.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } })
await way(tab, 'Wait mode')
await tab.evaluate(() => { window.__riffmaster.api().playbackRange = null; window.__riffmaster.api().tickPosition = 3840 * 2 })
await tab.click('.play')
check('the choice holds without storage', await tab.waitForSelector('.wait-status', { timeout: 8000 }).then(() => true, () => false))
await tab.click('.play')
// The input goes away while it is being set up.
await tab.click('button[title="Practice"]')
await tab.evaluate(() => {
  const list = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices)
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async (wanted) => (window.__stream = await open(wanted))
  navigator.mediaDevices.enumerateDevices = async () => {
    if (!window.__lost) {
      window.__lost = true
      setTimeout(() => window.__stream.getAudioTracks()[0].dispatchEvent(new Event('ended')), 100)
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    return list()
  }
})
await tab.click('button[title="Practice"]')
check('input lost while opening: Play is not stuck', (await until(tab, 'Play')) && (await tab.$('button:has-text("Try again")')) !== null)
await tab.waitForTimeout(800)
await tab.click('button:has-text("Try again")')
check('and Try again works, keeping the keyboard in the panel', (await until(tab, 'Start wait mode')) && (await tab.evaluate(() => document.activeElement?.matches('.practice'))))

check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
