// Chord diagrams above the tab: worked out from the notes of the sample tab,
// or taken from a file that names its chords (the chord-changes exercise);
// the chord being played picked out, a click going to where a chord comes
// next, and the strip on a phone. Dev server on 5199 (APP_URL); needs the sample tab.
import { chromium } from 'playwright-core'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const out = new URL('.', import.meta.url).pathname
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []

async function newPage(viewport) {
  const page = await (await browser.newContext({ viewport })).newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(APP)
  await page.waitForSelector('.library')
  return page
}
const names = (page) => page.$$eval('.chord-card .chord-name', (els) => els.map((e) => e.textContent))
const nowName = (page) => page.$eval('.chord-card[data-now] .chord-name', (e) => e.textContent).catch(() => null)
const tick = (page) => page.evaluate(() => window.__riffmaster.api().tickPosition)

// The sample tab, rhythm guitar: chords found in the notes.
const page = await newPage({ width: 1280, height: 800 })
await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await page.click('.track:nth-child(5) .track-name')
await page.waitForTimeout(1200)
check('the strip is off at first', (await page.$('.chord-strip')) === null)
await page.click('button[title="Chords"]')
await page.waitForSelector('.chord-card')
const found = await names(page)
check('the chords are found in the notes', found.includes('Am') && found.includes('C') && found.length >= 8, found.join(' '))
check('and said to be', /found in the tab/.test(await page.textContent('.chord-source')))
const diagrams = await page.$$eval('.chord-diagram', (els) => els.length)
check('each has a diagram', diagrams === found.length, `${diagrams} diagrams`)
check('the toggle is pressed', (await page.getAttribute('button[title="Chords"]', 'aria-pressed')) === 'true')
const rect = await page.$eval('.viewport', (e) => e.getBoundingClientRect().top)
const strip = await page.$eval('.chord-strip', (e) => e.getBoundingClientRect())
check('the strip sits above the tab', Math.abs(strip.bottom - rect) <= 1, `${strip.bottom} / ${rect}`)

// A click on a chord goes to the bar where it comes next.
const target = found.indexOf('Am')
await page.click(`.chord-card:nth-child(${target + 1})`)
await page.waitForTimeout(500)
const at = await tick(page)
check('a click goes to where the chord is played', at > 0 && (await nowName(page)) === 'Am', `${at} ${await nowName(page)}`)
await page.screenshot({ path: `${out}chords-desktop.png` })

// Playing on, the chord picked out follows the song.
await page.click('.play')
const seen = new Set()
for (let i = 0; i < 30; i++) {
  const name = await nowName(page)
  if (name) seen.add(name)
  await page.waitForTimeout(250)
}
await page.click('.play')
check('the chord played is picked out as the song goes', seen.size >= 2, [...seen].join(', '))
const next = await page.$$eval('.chord-card[data-next]', (els) => els.length)
check('and the next one', next === 1)

// A track of single notes has none.
await page.click('.track:nth-child(6) .track-name')
await page.waitForTimeout(800)
check('a bass line has no chords', /No chords in this track/.test(await page.textContent('.chord-strip')))

// Remembered on the device.
await page.reload()
await page.waitForSelector('.library')
check('the choice is remembered', await page.evaluate(() => JSON.parse(localStorage.getItem('riffmaster.prefs') ?? '{}').showChords === true))

// A file that names its chords: the chord-changes exercise, C – Am – F – G.
const exercise = await newPage({ width: 1280, height: 800 })
await exercise.evaluate(() => localStorage.setItem('riffmaster.prefs', JSON.stringify({ showChords: true })))
await exercise.reload()
await exercise.waitForSelector('.library')
await exercise.click('.action-menu button:has-text("Exercises")')
await exercise.click('.action-menu-list button:has-text("Scales and drills")')
await exercise.waitForSelector('dialog[open] select[name=exercise]')
await exercise.selectOption('dialog[open] select[name=exercise]', 'chord-changes')
await exercise.waitForTimeout(300)
await exercise.selectOption('dialog[open] select[name=chords]', '5')
await exercise.click('dialog[open] button[type=submit]')
await exercise.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await exercise.waitForSelector('.chord-card')
check('chords a file names are used, in order', (await names(exercise)).join(' ') === 'C Am F G', (await names(exercise)).join(' '))
check('and said to be from the file', /from the file/.test(await exercise.textContent('.chord-source')))
const f = await exercise.$eval('.chord-card:nth-child(3) .chord-diagram', (e) => e.getAttribute('aria-label'))
check("with the file's diagram", f === 'F: 1 3 3 2 1 1', f)
check('the F has a barre', (await exercise.$$eval('.chord-card:nth-child(3) rect.chord-dot', (els) => els.length)) === 1)
await exercise.screenshot({ path: `${out}chords-exercise.png` })

// On a phone the strip scrolls across, keeping the chord played in sight.
const phone = await newPage({ width: 390, height: 844 })
await phone.evaluate(() => localStorage.setItem('riffmaster.prefs', JSON.stringify({ showChords: true })))
await phone.reload()
await phone.waitForSelector('.library')
await phone.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await phone.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
// Show the rhythm guitar from the track list.
await phone.click('.tracks-toggle')
await phone.click('.track:nth-child(5) .track-name')
await phone.waitForTimeout(1200)
await phone.waitForSelector('.chord-card', { timeout: 10000 }).catch(() => {})
const wide = await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
check('phone: the page does not scroll across', wide)
const row = await phone.$eval('.chord-row', (e) => ({ scroll: e.scrollWidth, client: e.clientWidth })).catch(() => null)
check('phone: the chords scroll across in their row', row !== null && row.scroll > row.client, JSON.stringify(row))
const last = await phone.$$eval('.chord-card', (els) => els.length)
await phone.click(`.chord-card:nth-child(${last})`)
await phone.waitForTimeout(900)
check('phone: the chord clicked is the one picked out', (await phone.$eval('.chord-card[data-now]', (e) => e.getAttribute('aria-current')).catch(() => null)) === 'true' && (await phone.$$eval('.chord-card', (els) => els.findIndex((e) => e.hasAttribute('data-now')))) === last - 1)
const inSight = await phone.$eval('.chord-card[data-now]', (card) => {
  const row = card.parentElement.getBoundingClientRect()
  const box = card.getBoundingClientRect()
  return box.left >= row.left - 1 && box.right <= row.right + 1
}).catch(() => false)
check('phone: the chord played is scrolled into sight', inSight)
await phone.screenshot({ path: `${out}chords-phone.png` })

// The toolbar still fits where the names go under the icons.
const medium = await newPage({ width: 700, height: 800 })
await medium.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await medium.waitForSelector('.transport .play:not(:disabled)', { timeout: 60000 })
const fits = await medium.evaluate(() => {
  const row = [...document.querySelectorAll('.toggles .toggle')]
  return new Set(row.map((e) => Math.round(e.getBoundingClientRect().top))).size === 1 && document.documentElement.scrollWidth <= window.innerWidth
})
check('700 px: the toolbar fits with the Chords button', fits)
await medium.screenshot({ path: `${out}chords-700.png` })

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
