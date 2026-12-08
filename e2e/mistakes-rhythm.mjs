// Timing-only practice and "Practise my mistakes". A synthesized performance is
// fed in as the microphone, as in practice.mjs. Run `node expected.mjs` first.
// `node mistakes-rhythm.mjs rhythm|mistakes|all`; the dev server is on 5199 (APP_URL).
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { synthesize } from '../src/practice/synth.ts'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const out = new URL('.', import.meta.url).pathname
const RATE = 48000
const LEAD = 8 // seconds of silence before the performance
const BAR = 3840
const expectedAll = JSON.parse(fs.readFileSync(`${out}expected.json`))
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}

function writeWav(path, samples) {
  const data = Buffer.alloc(44 + samples.length * 2)
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22)
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2)
  fs.writeFileSync(path, data)
}

async function open(wav, practice) {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/brave-browser',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
  })
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] })).newPage()
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(APP)
  await page.waitForSelector('.library')
  await page.evaluate((value) => localStorage.setItem('riffmaster.practice', JSON.stringify(value)), practice)
  await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
  await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
  await page.click('.track:nth-child(5) .track-name')
  await page.waitForTimeout(1500)
  return { browser, page, errors }
}

/** The intro (bars 1 to 4) of the rhythm guitar in time, every pitch three semitones out. */
async function intro(listen) {
  const notes = []
  for (const beat of expectedAll[4].filter((n) => n.tick < 4 * BAR - 60)) {
    for (const midi of beat.midi) notes.push({ timeSec: LEAD + beat.timeMs / 1000, midi: midi + 3, durationSec: 1.2 })
  }
  const wav = `${out}take-rhythm.wav`
  writeWav(wav, synthesize(notes, RATE, LEAD + 16, { noiseFloor: 0.001 }))
  const { browser, page, errors } = await open(wav, { leeway: 'normal', listen })
  await page.evaluate((end) => { window.__riffmaster.api().playbackRange = { startTick: 0, endTick: end } }, 4 * BAR)
  await page.waitForTimeout(300)
  const opened = Date.now()
  await page.click('button[title="Practice"]')
  await page.waitForFunction(() => document.querySelector('.play[aria-label^="Start"]:not(:disabled)'), null, { timeout: 10000 })
  const countIn = (4 * 60) / 96
  await page.waitForTimeout(Math.max(0, (LEAD - countIn - 0.75) * 1000 - (Date.now() - opened)))
  await page.click('.play')
  await page.waitForSelector('.practice-results', { timeout: 30000 })
  const text = (await page.textContent('.practice-results')).replace(/\s+/g, ' ')
  await browser.close()
  return { text, accuracy: Number(text.match(/(\d+)%/)?.[1]), errors }
}

async function rhythm() {
  const notes = await intro('notes')
  check('rhythm: wrong notes in time score little when the notes count', notes.accuracy < 20 && /notes/.test(notes.text), notes.text.slice(0, 60))
  const timing = await intro('rhythm')
  check('rhythm: the same playing scores well for timing only', timing.accuracy >= 90, timing.text.slice(0, 60))
  check('rhythm: the result says it counted beats, for timing only', /\d+ of \d+ beats/.test(timing.text) && /Timing only/.test(timing.text), timing.text.slice(0, 80))
  check('rhythm: no console errors', [...notes.errors, ...timing.errors].length === 0, [...notes.errors, ...timing.errors].slice(0, 3).join(' | '))
}

async function mistakes() {
  // Timing only, and a muted strum every 80 ms: whatever the tempo, a beat
  // always has an attack within 40 ms of it, so every round passes.
  const strums = []
  for (let t = 2; t < 150; t += 0.08) strums.push({ timeSec: t, midi: 40, muted: true })
  const wav = `${out}take-mistakes-drill.wav`
  writeWav(wav, synthesize(strums, RATE, 152, { noiseFloor: 0.001 }))
  const { browser, page, errors } = await open(wav, { leeway: 'loose', listen: 'rhythm', trainer: { threshold: 0.8, step: 0.1 } })
  // Bars 3 and 10 went a quarter wrong at full tempo in the last two takes.
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('riffmaster')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const songs = await new Promise((resolve) => {
      const request = db.transaction('songs').objectStore('songs').getAll()
      request.onsuccess = () => resolve(request.result)
    })
    const now = Date.now()
    const base = { songId: songs[0].id, trackIndex: 4, speed: 1, startBar: 0, endBar: 12, scored: 16, onTime: 12, early: 0, late: 0, missed: 4, accuracy: 0.75, trainer: false }
    const bars = { 2: { scored: 8, missed: 2, offTime: 0 }, 9: { scored: 8, missed: 2, offTime: 0 }, 5: { scored: 8, missed: 0, offTime: 0 } }
    await new Promise((resolve, reject) => {
      const tx = db.transaction('takes', 'readwrite')
      tx.objectStore('takes').put({ ...base, id: 'm1', at: now - 60_000, bars })
      tx.objectStore('takes').put({ ...base, id: 'm2', at: now - 30_000, bars })
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
  })
  // Seen again by opening the song once more.
  await page.click('.topbar .button')
  await page.waitForSelector('.song-open')
  await page.click('.song-open')
  await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
  await page.click('.track:nth-child(5) .track-name')
  await page.waitForTimeout(1000)
  await page.click('button[title="Practice"]')
  await page.waitForFunction(() => document.querySelector('.play[aria-label^="Start"]:not(:disabled)'), null, { timeout: 10000 })
  await page.click('.practice button:has-text("History")')
  const button = page.locator('.history button:has-text("Practise my mistakes")')
  const title = (await button.getAttribute('title').catch(() => '')) ?? ''
  check('mistakes: the history offers the bars that keep going wrong', /bar 3 from 90%, bar 10 from 90%/.test(title), title)
  await page.screenshot({ path: `${out}mistakes-history.png` })
  await button.click()
  await page.waitForTimeout(600)
  const focus = () => page.textContent('.trainer-focus').catch(() => '')
  const range = () => page.evaluate(() => window.__riffmaster.range())
  const tempo = () => page.textContent('.tempo-percent')
  check('mistakes: it starts on the first passage', /Your mistakes, 1 of 2: bar 3/.test(await focus()), await focus())
  const first = await range()
  // A selection ends where its last beat does.
  const inBar = (range, bar) => range?.startTick === bar * BAR && range.endTick > (bar + 0.5) * BAR && range.endTick <= (bar + 1) * BAR
  check('mistakes: the passage is selected', inBar(first, 2), JSON.stringify(first))
  check('mistakes: at its own tempo', (await tempo()) === '90%', await tempo())
  check('mistakes: the button stops the trainer', /Stop trainer/.test(await page.getAttribute('.play', 'aria-label')))
  await page.screenshot({ path: `${out}mistakes-running.png` })
  // Stop ends the whole drill; the button starts it over.
  await page.click('.play')
  await page.waitForTimeout(1500)
  check('mistakes: Stop ends the drill', (await page.$('.trainer-focus')) === null && !/Stop/.test(await page.getAttribute('.play', 'aria-label')), await page.getAttribute('.play', 'aria-label'))
  await page.click('.history button:has-text("Practise my mistakes")')
  await page.waitForTimeout(600)
  check('mistakes: and the button starts it over', /1 of 2: bar 3/.test(await focus()), await focus())

  const moved = await page.waitForFunction(() => /2 of 2: bar 10/.test(document.querySelector('.trainer-focus')?.textContent ?? ''), null, { timeout: 60000 }).then(() => true, () => false)
  const status = await page.textContent('.trainer-status').catch(() => '')
  check('mistakes: a passage passed at the written tempo moves on to the next', moved && /Bar 3 passed at the written tempo\. Next, bar 10 from 90%/.test(status), status)
  const second = await range()
  check('mistakes: the next passage is selected, from its own tempo', inBar(second, 9) && (await tempo()) === '90%', `${JSON.stringify(second)} ${await tempo()}`)

  const done = await page.waitForFunction(() => /Your mistakes are done/.test(document.querySelector('.trainer-status')?.textContent ?? ''), null, { timeout: 60000 }).then(() => true, () => false)
  const end = await page.textContent('.trainer-status').catch(() => '')
  check('mistakes: it ends when every passage is done', done && /bar 3 and bar 10 passed at the written tempo/.test(end), end)
  check('mistakes: the focus line goes', (await page.$('.trainer-focus')) === null)
  check('mistakes: Play is back to starting a take', !/Stop/.test(await page.getAttribute('.play', 'aria-label')), await page.getAttribute('.play', 'aria-label'))
  await page.screenshot({ path: `${out}mistakes-done.png` })
  // The history, open from before, shows again once the drill is over.
  await page.waitForSelector('.history table', { timeout: 3000 }).catch(() => {})
  const rows = await page.$$eval('.history table tbody tr', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')))
  check('mistakes: the rounds are in the history, marked as timing only', rows.filter((row) => /timing/.test(row)).length >= 3, rows.slice(0, 3).join(' | '))

  check('mistakes: with them clean, the button goes', (await page.$('.history button:has-text("Practise my mistakes")')) === null)
  check('mistakes: no console errors', errors.length === 0, errors.slice(0, 3).join(' | '))
  await browser.close()
}

const which = process.argv[2] ?? 'all'
if (which === 'all' || which === 'rhythm') await rhythm()
if (which === 'all' || which === 'mistakes') await mistakes()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
