// Mixes: one click for each track's mute, solo and volume, the click and the
// song's recording. The app's own mixes for the track shown, the mix playing
// picked out, a mix saved under a name, kept with the song and removed, the
// recording's mixes once a recording is added, and the row on a phone.
// Each track's instrument icon. Dev server on 5199 (APP_URL); needs the sample tab.
import fs from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const SAMPLE = new URL('../samples/californication.gp', import.meta.url).pathname
const out = new URL('.', import.meta.url).pathname
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
if (!fs.existsSync(SAMPLE)) {
  console.log('SKIP  needs samples/californication.gp')
  process.exit(0)
}

// A short "recording": a few seconds of a quiet tone, enough to be added.
function writeTone(path, seconds) {
  const rate = 22050
  const count = rate * seconds
  const data = Buffer.alloc(44 + count * 2)
  data.write('RIFF', 0); data.writeUInt32LE(36 + count * 2, 4); data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(count * 2, 40)
  for (let i = 0; i < count; i++) data.writeInt16LE(Math.round(Math.sin((i * 2 * Math.PI * 220) / rate) * 3000), 44 + i * 2)
  fs.writeFileSync(path, data)
}
const folder = mkdtempSync(join(tmpdir(), 'riffmaster-mixes-'))
const band = join(folder, 'band.wav')
const backing = join(folder, 'band (no guitar).wav')
writeTone(band, 6)
writeTone(backing, 6)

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
const ready = (page) => page.waitForSelector('.transport .play:not(:disabled)', { timeout: 60000 })
/** A mix in the menu, found whether the menu is open or not. */
const mix = (name) => `.mix-menu .mix-choice:has(span:text-is("${name}"))`
const offered = async (page, name) => (await page.$(mix(name))) !== null
const pressed = (page) => page.$$eval('.mix-menu .mix-choice[aria-checked="true"] span', (els) => els.map((e) => e.textContent))
const current = (page) => page.textContent('.mix-trigger .mix-current')
const menuOpen = (page) => page.$eval('.mix-menu', (e) => !e.hidden)
/** Opens the menu and picks a mix in it. */
async function pick(page, name) {
  if (!(await menuOpen(page))) await page.click('.mix-trigger')
  await page.click(mix(name))
}
/** Each track's mute and solo, as "label:MS" with a dash for off. */
const tracks = (page) =>
  page.$$eval('.tracks .track', (els) =>
    els.map((e) => {
      const [m, s] = e.querySelectorAll('.chip')
      return `${e.querySelector('.track-title').textContent}:${m.getAttribute('aria-pressed') === 'true' ? 'M' : '-'}${s.getAttribute('aria-pressed') === 'true' ? 'S' : '-'}`
    }),
  )
const flags = (list, flag) => list.filter((item) => item.split(':')[1].includes(flag)).map((item) => item.split(':')[0])
const metronome = (page) => page.getAttribute('button[title^="Metronome"]', 'aria-pressed')

const page = await newPage({ width: 1280, height: 900 })
await page.setInputFiles('input[type=file]', SAMPLE)
await ready(page)
await page.click('.track:nth-child(5) .track-name')
await page.waitForTimeout(500)
const shown = await page.textContent('.track.active .track-title')
// Each track has its instrument's icon.
const kinds = await page.$$eval('.tracks .track', (els) => els.map((e) => e.querySelector('.track-icon svg') && e.querySelector('.track-icon').title))
check('each track has an icon for its instrument', kinds.join() === 'Voice,Voice,Voice,Guitar,Guitar,Bass,Keys,Keys,Drums', kinds.join())
const trigger = await page.$eval('.mix-trigger', (e) => e.getBoundingClientRect().height)
check('the mixes are folded into one line', !(await menuOpen(page)) && trigger < 40, `${trigger} px`)
check('which says the mix heard', (await current(page)) === 'Full band', await current(page))
await page.click('.mix-trigger')
check('a click on it opens the menu', await menuOpen(page))
const names = await page.$$eval('.mix-menu .mix-choice span', (els) => els.map((e) => e.textContent))
check('the app offers its mixes', ['Full band', 'Without my part', 'My part alone', 'Drums and bass', 'Click only', 'Save this mix…'].every((name) => names.includes(name)), names.join(', '))
check('each with an icon', (await page.$$eval('.mix-menu .mix-choice', (els) => els.every((e) => e.querySelector('svg')))))
check('the mix playing is picked out', (await pressed(page)).join() === 'Full band', (await pressed(page)).join())
await page.keyboard.press('Escape')
check('Escape folds it away', !(await menuOpen(page)))

await pick(page, 'Without my part')
await page.waitForTimeout(200)
let now = await tracks(page)
check('Without my part mutes the track shown, and only it', flags(now, 'M').join() === shown && flags(now, 'S').length === 0, now.join(' '))
check('and is picked out in its place', (await pressed(page)).join() === 'Without my part' && (await current(page)) === 'Without my part')
check('picking one folds the menu away', !(await menuOpen(page)))

await pick(page, 'My part alone')
await page.waitForTimeout(200)
now = await tracks(page)
check('My part alone solos it instead', flags(now, 'S').join() === shown && flags(now, 'M').length === 0, now.join(' '))

await pick(page, 'Drums and bass')
await page.waitForTimeout(200)
now = await tracks(page)
const soloed = flags(now, 'S')
check('Drums and bass solos the drums and the bass', soloed.length >= 2 && soloed.some((name) => /bass/i.test(name)) && soloed.some((name) => /drum/i.test(name)) && !soloed.includes(shown), soloed.join(', '))

await pick(page, 'Click only')
await page.waitForTimeout(200)
now = await tracks(page)
check('Click only mutes every track and turns the click on', flags(now, 'M').length === now.length && flags(now, 'S').length === 0 && (await metronome(page)) === 'true', now.join(' '))

await pick(page, 'Full band')
await page.waitForTimeout(200)
now = await tracks(page)
check('Full band puts every track back', flags(now, 'M').length === 0 && flags(now, 'S').length === 0, now.join(' '))
check('and leaves the click as it was', (await metronome(page)) === 'true')
await page.click('button[title^="Metronome"]')

// A changed mix is no mix offered.
await page.click(`.track:nth-child(1) .chip[title="Mute"]`)
await page.waitForTimeout(200)
check('a mix set by hand picks none out', (await pressed(page)).length === 0 && (await current(page)) === 'Your own', `${(await pressed(page)).join()} ${await current(page)}`)

// Saving: the mix as it is, volumes too.
await page.click('.sidebar-head .toggle')
await page.waitForSelector('.track-volume input')
await page.focus('.track:nth-child(8) .track-volume input')
for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
await pick(page, 'Save this mix…')
await page.waitForSelector('dialog[open] .field input')
await page.fill('dialog[open] .field input', 'Quiet drums')
await page.click('dialog[open] button[type=submit]')
await page.waitForSelector(mix('Quiet drums'), { state: 'attached' })
check('a saved mix is offered, and picked out', (await pressed(page)).join() === 'Quiet drums', (await pressed(page)).join())
const saved = await tracks(page)
await pick(page, 'Full band')
await page.waitForTimeout(200)
const volume = () => page.$eval('.track:nth-child(8) .volume-value', (e) => e.textContent)
check("another mix changes it, leaving the volumes alone", (await pressed(page)).join() === 'Full band' && (await volume()) === '80%')
await pick(page, 'Quiet drums')
await page.waitForTimeout(200)
check('the saved mix puts it all back', (await tracks(page)).join() === saved.join() && (await volume()) === '80%', `${(await tracks(page)).join(' ')} ${await volume()}`)

await page.dblclick('.track:nth-child(8) .track-volume input')
await page.waitForTimeout(200)
check('a volume changed takes the pick from the saved mix', !(await pressed(page)).includes('Quiet drums'), (await pressed(page)).join())
await pick(page, 'Quiet drums')
await page.waitForTimeout(200)

// Kept with the song.
await page.waitForTimeout(800)
await page.click('.topbar .button')
await page.waitForSelector('.song-open')
await page.reload()
await page.waitForSelector('.song-open')
await page.click('.song-open')
await ready(page)
await page.waitForSelector('.mixes')
check('the saved mix is kept with the song', (await offered(page, 'Quiet drums')) && (await current(page)) === 'Quiet drums', await current(page))
await page.click('.mix-trigger')
await page.click('.mix-remove[aria-label="Remove the mix Quiet drums"]')
check('a saved mix can be removed', !(await offered(page, 'Quiet drums')))
await pick(page, 'Full band')

// With the song's recording on this device, its mixes are offered too.
await page.click('.sound-settings > summary')
await page.setInputFiles('.recording-controls input[aria-label="Recording"]', band)
await page.waitForSelector('.recording-controls label:has-text("Play the recording") input', { timeout: 60000 })
await page.waitForFunction(() => !document.querySelector('.recording-controls')?.textContent.includes('Lining up'), null, { timeout: 60000 }).catch(() => {})
await page.waitForSelector(mix('Recording'), { state: 'attached' })
const playOn = () => page.isChecked('.recording-controls label:has-text("Play the recording") input')
const tabMuted = () => page.isChecked('.recording-controls label:has-text("Mute the tab") input')
check('a recording brings its mixes', await offered(page, 'Recording and my part'))
check('the recording playing with the tab silent is the Recording mix', (await playOn()) && (await tabMuted()) && (await pressed(page)).join() === 'Recording', (await pressed(page)).join())
await pick(page, 'Full band')
await page.waitForTimeout(200)
check("the tab's mixes stop the recording", !(await playOn()) && (await pressed(page)).join() === 'Full band')
await pick(page, 'Recording and my part')
await page.waitForTimeout(200)
now = await tracks(page)
check('Recording and my part plays it with the track shown over it', (await playOn()) && !(await tabMuted()) && flags(now, 'S').join() === shown, now.join(' '))
await page.setInputFiles('.recording-controls input[aria-label="Version without guitar"]', backing)
await page.waitForSelector('.recording-controls label:has-text("Without guitar") input', { timeout: 60000 })
await page.waitForSelector(mix('Recording without guitar'), { state: 'attached' })
await pick(page, 'Recording without guitar')
await page.waitForTimeout(200)
check('Recording without guitar plays that version, the tab silent', (await playOn()) && (await tabMuted()) && (await page.isChecked('.recording-controls label:has-text("Without guitar") input')) && (await pressed(page)).join() === 'Recording without guitar', (await pressed(page)).join())
await page.screenshot({ path: `${out}mixes-desktop.png`, clip: { x: 0, y: 50, width: 300, height: 850 } })
await page.click('.mix-trigger')
await page.waitForTimeout(300)
const inSight = await page.evaluate(() => {
  const menu = document.querySelector('.mix-menu').getBoundingClientRect()
  const sidebar = document.querySelector('.sidebar').getBoundingClientRect()
  return menu.bottom <= sidebar.bottom + 1 && menu.top >= sidebar.top - 1
})
check('opened low in the panel, the whole menu is scrolled into sight', inSight)
await page.screenshot({ path: `${out}mixes-menu.png`, clip: { x: 0, y: 50, width: 300, height: 850 } })
await page.keyboard.press('Escape')

// On a phone it is one line in the track list, and the menu stays inside it.
const phone = await newPage({ width: 390, height: 844 })
await phone.setInputFiles('input[type=file]', SAMPLE)
await ready(phone)
await phone.click('.tracks-toggle')
await phone.waitForSelector('.mix-trigger')
await phone.click('.mix-trigger')
const fits = await phone.evaluate(() => {
  const menu = document.querySelector('.mix-menu').getBoundingClientRect()
  const sidebar = document.querySelector('.sidebar').getBoundingClientRect()
  return document.documentElement.scrollWidth <= window.innerWidth && menu.left >= sidebar.left - 1 && menu.right <= sidebar.right + 1
})
check('phone: the open menu fits in the track list', fits)
await phone.screenshot({ path: `${out}mixes-phone.png` })
await pick(phone, 'Without my part')
await phone.waitForTimeout(300)
check('phone: a mix can be picked', (await current(phone)) === 'Without my part')

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
fs.rmSync(folder, { recursive: true, force: true })
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
