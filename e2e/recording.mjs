// Playing along with a recording of the song: a "recording" of the sample tab is synthesized,
// played 3% slower than written with a drift, and starting 5 s in. Adding it lines it up by
// itself; the anchors must land where the bars really are. Then Play must keep the recording
// in step with the tab, also at half speed and after a jump; the line-up dialog moves it and
// taps bars in; it is kept after a reload; removing it takes it away. A version without the
// lead guitar, starting 1.5 s later, is added beside it: it is lined up with the recording by
// itself, plays in its place at the same moment of the song, and goes when the recording goes.
// Needs the dev server (APP_URL, default port 5199) and the sample tab.
import fs from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { synthesize } from '../src/practice/synth.ts'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const here = new URL('.', import.meta.url).pathname
const SAMPLE = new URL('../samples/californication.gp', import.meta.url).pathname
const RATE = 22050
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
if (!fs.existsSync(SAMPLE)) {
  console.log('SKIP  needs samples/californication.gp')
  process.exit(0)
}

// The tab runs at 96 bpm throughout: 625 ms a beat of 960 ticks.
const tabMs = (tick) => (tick * 625) / 960
/** Where the "band" plays a moment of the tab: later, slower, and drifting. */
const truth = (ms) => 5000 + ms * 1.03 + 250 * Math.sin(ms / 40000)

const expected = JSON.parse(fs.readFileSync(`${here}expected.json`))
// Guitars and bass; the drums (track 8) are left out, as the synthesizer has no drums.
const notes = [0, 4, 5]
  .flatMap((track) => expected[track].map((beat) => ({ ...beat, lead: track === 0 })))
  .flatMap((beat, i, all) => {
    const next = all.find((other, j) => j > i && other.timeMs > beat.timeMs)?.timeMs ?? beat.timeMs + 1500
    return beat.midi.map((midi) => ({ timeSec: truth(beat.timeMs) / 1000, midi, durationSec: Math.min(1.5, (truth(next) - truth(beat.timeMs)) / 1000 + 0.05), lead: beat.lead }))
  })
  .sort((a, b) => a.timeSec - b.timeSec)
const lastSec = notes.at(-1).timeSec + 3
const samples = synthesize(notes, RATE, lastSec, { noiseFloor: 0.001, pickNoise: 0.1 })
const folder = mkdtempSync(join(tmpdir(), 'riffmaster-recording-'))
function writeWav(path, sound) {
  let peak = 0
  for (const value of sound) peak = Math.max(peak, Math.abs(value))
  const data = Buffer.alloc(44 + sound.length * 2)
  data.write('RIFF', 0); data.writeUInt32LE(36 + sound.length * 2, 4); data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22)
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(sound.length * 2, 40)
  for (let i = 0; i < sound.length; i++) data.writeInt16LE(Math.round((sound[i] / peak) * 0.8 * 32767), 44 + i * 2)
  fs.writeFileSync(path, data)
}
const wavPath = join(folder, 'californication-band.wav')
writeWav(wavPath, samples)
console.log(`recording: ${notes.length} notes, ${lastSec.toFixed(0)} s, ${wavPath}`)

// The band without the lead guitar (track 0), with 1.5 s more before it starts.
const BACKING_LATER_MS = 1500
const backingNotes = notes.filter((note) => !note.lead).map((note) => ({ ...note, timeSec: note.timeSec + BACKING_LATER_MS / 1000 }))
const backingPath = join(folder, 'californication-band (no guitar).wav')
writeWav(backingPath, synthesize(backingNotes, RATE, lastSec + BACKING_LATER_MS / 1000, { noiseFloor: 0.001, pickNoise: 0.1 }))

const browser = await chromium.launch({
  executablePath: '/usr/bin/brave-browser',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.goto(APP)
await page.waitForSelector('.library-empty')
await page.setInputFiles('input[type=file]', SAMPLE)
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })

const summary = '.sound-settings > summary'
await page.waitForSelector('.sound-settings', { timeout: 30000 })
if (!(await page.$eval('.sound-settings', (e) => e.open))) await page.click(summary)
await page.waitForSelector('.recording-controls button:has-text("Add a recording")')
check('a song offers to add its recording', true)
await page.setInputFiles('.recording-controls input[aria-label="Recording"]', wavPath)
const started = Date.now()
await page.waitForFunction(() => /Lined up by the app/.test(document.querySelector('.recording-controls .recording-hint[role=status]')?.textContent ?? ''), null, { timeout: 180000 })
check('adding it lines it up by itself', true, `${((Date.now() - started) / 1000).toFixed(1)} s`)
check('the sound settings say a recording plays', (await page.$eval(summary, (e) => e.textContent)).includes('recording'))

/** The version without guitar as kept on this device. */
async function storedBacking() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('riffmaster')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const all = await new Promise((resolve) => {
      const request = db.transaction('songBacking').objectStore('songBacking').getAll()
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return all[0] ?? null
  })
}

async function storedRecording() {
  await page.waitForTimeout(700)
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('riffmaster')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const songs = await new Promise((resolve) => {
      const request = db.transaction('songs').objectStore('songs').getAll()
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return songs.find((song) => song.deletedAt === null)?.settings.recording ?? null
  })
}

const kept = await storedRecording()
const errorsMs = kept.anchors.map((anchor) => anchor.ms - truth(tabMs(anchor.tick)))
if (process.env.DEBUG_RECORDING) console.log(kept.anchors.map((anchor, i) => `${anchor.tick / 3840 + 1}:${Math.round(errorsMs[i])}`).join(' '))
const sorted = errorsMs.map(Math.abs).sort((a, b) => a - b)
const median = sorted[Math.floor(sorted.length / 2)]
const p90 = sorted[Math.floor(sorted.length * 0.9)]
check('an anchor for nearly every bar', kept.anchors.length >= 100, `${kept.anchors.length} anchors`)
check('the anchors are where the bars are heard', median < 50 && p90 < 120, `median ${median.toFixed(0)} ms, 90% within ${p90.toFixed(0)} ms, worst ${sorted.at(-1).toFixed(0)} ms`)
check('the tab is muted while it plays', kept.muteTab === true && kept.on === true)

/** How far the recording is from where it should be, in ms, sampled while playing. */
async function offsets(count = 8, later = 0) {
  const out = []
  for (let i = 0; i < count; i++) {
    await page.waitForTimeout(400)
    const now = await page.evaluate(() => {
      const audio = document.querySelector('audio.song-recording')
      return { tick: window.__riffmaster.api().tickPosition, at: audio.currentTime * 1000, paused: audio.paused, rate: audio.playbackRate }
    })
    if (now.paused) {
      out.push(Infinity)
      continue
    }
    out.push(now.at - later - truth(tabMs(now.tick)))
  }
  return out
}
const spread = (values) => {
  const finite = values.filter(Number.isFinite)
  const abs = finite.map(Math.abs).sort((a, b) => a - b)
  return { finite: finite.length, median: abs[Math.floor(abs.length / 2)] ?? Infinity, text: values.map((v) => (Number.isFinite(v) ? Math.round(v) : 'paused')).join(' ') }
}

// Play from bar 30.
await page.evaluate(() => {
  window.__riffmaster.api().tickPosition = 29 * 3840
})
await page.click('.play')
await page.waitForTimeout(1500)
let found = spread(await offsets())
// The tab's clock moves in steps of an audio buffer, so a reading can be a few tens of ms off either way.
check('the recording plays in step with the tab', found.finite === 8 && found.median < 90, found.text)

await page.$eval('.tempo input', (e) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  set.call(e, '0.5')
  e.dispatchEvent(new Event('input', { bubbles: true }))
})
await page.waitForTimeout(1500)
const rate = await page.$eval('audio.song-recording', (e) => e.playbackRate)
found = spread(await offsets())
check('at half speed it runs at half speed, still in step', Math.abs(rate - 0.515) < 0.05 && found.finite === 8 && found.median < 110, `rate ${rate.toFixed(3)}; ${found.text}`)
await page.click('.tempo-readout')
await page.click('.tempo-menu button:has-text("Written tempo")')

await page.evaluate(() => {
  window.__riffmaster.api().tickPosition = 70 * 3840
})
await page.waitForTimeout(1200)
found = spread(await offsets(5))
check('after a jump it follows at once', found.finite === 5 && found.median < 90, found.text)

await page.click('.play')
await page.waitForTimeout(600)
check('pausing the tab pauses it', await page.$eval('audio.song-recording', (e) => e.paused))

// The version without guitar.
await page.setInputFiles('.recording-controls input[aria-label="Version without guitar"]', backingPath)
await page.waitForSelector('.recording-controls label:has-text("Without guitar") input:checked', { timeout: 60000 })
const backing = await storedBacking()
check('a version without guitar is lined up with the recording by itself', Math.abs(backing.offsetMs - BACKING_LATER_MS) <= 15, `${backing.offsetMs} ms later`)
check('the sound settings say it plays without guitar', (await page.$eval(summary, (e) => e.textContent)).includes('without guitar'))
await page.evaluate(() => {
  window.__riffmaster.api().tickPosition = 29 * 3840
})
await page.click('.play')
await page.waitForTimeout(1500)
found = spread(await offsets(6, backing.offsetMs))
check('it plays in place of the recording, in step with the tab', found.finite === 6 && found.median < 90, found.text)
await page.click('.recording-controls label:has-text("Without guitar") input')
await page.waitForTimeout(1200)
found = spread(await offsets(5))
check('switching back to the full band carries on where it was', found.finite === 5 && found.median < 90, found.text)
await page.click('.play')
await page.waitForTimeout(400)

// Switched off, Play leaves it silent.
await page.click('.recording-controls label:has-text("Play the recording") input')
await page.click('.play')
await page.waitForTimeout(1200)
check('switched off it stays silent', await page.$eval('audio.song-recording', (e) => e.paused))
await page.click('.play')
await page.click('.recording-controls label:has-text("Play the recording") input')

// The line-up dialog: moving it, and tapping bars in.
await page.evaluate(() => {
  window.__riffmaster.api().tickPosition = 40 * 3840
})
await page.waitForTimeout(400)
await page.click('.recording-controls button:has-text("Line up")')
await page.waitForSelector('dialog[open].recording-dialog')
await page.screenshot({ path: `${here}recording-dialog.png` })
check('the dialog says how the version without guitar lines up', /Starts 1\.5 s later than the recording/.test(await page.textContent('dialog[open]')))
const before = (await storedRecording()).anchors
await page.click('dialog[open] button:has-text("20 ms earlier")')
await page.click('dialog[open] button:has-text("20 ms earlier")')
const moved = (await storedRecording()).anchors
check('earlier moves every anchor by 20 ms a press', moved.length === before.length && moved.every((anchor, i) => Math.abs(anchor.ms - before[i].ms - 40) < 0.2))
await page.click('dialog[open] button:has-text("20 ms later")')
await page.click('dialog[open] button:has-text("20 ms later")')

await page.click('dialog[open] button:has-text("Tap from bar 41")')
await page.waitForSelector('dialog[open] .tap-button')
check('tapping starts at the bar the tab is on', (await page.textContent('dialog[open] .tap-button')).includes('bar 41'))
const tapped = []
for (let bar = 40; bar < 44; bar++) {
  // Tap when the recording reaches the bar, by the truth, a little late on purpose.
  const wantSec = (truth(tabMs(bar * 3840)) + 30) / 1000
  await page.waitForFunction((want) => document.querySelector('audio.song-recording').currentTime >= want, wantSec, { timeout: 15000 })
  await page.keyboard.press('Space')
  tapped.push(bar)
}
check('Space taps bars in', (await page.textContent('dialog[open] .tap-button')).includes('bar 45'))
await page.click('dialog[open] button:has-text("Keep the taps")')
await page.waitForSelector('dialog[open] .recording-hint:has-text("Lined up by tapping")')
const afterTaps = await storedRecording()
const tapErrors = tapped.map((bar) => afterTaps.anchors.find((anchor) => anchor.tick === bar * 3840)).map((anchor, i) => (anchor ? anchor.ms - truth(tabMs(tapped[i] * 3840)) : Infinity))
check('the taps take the place of those bars', afterTaps.source === 'tapped' && tapErrors.every((e) => Math.abs(e) < 80), tapErrors.map(Math.round).join(' '))
check('the bars around them are kept', afterTaps.anchors.some((anchor) => anchor.tick === 39 * 3840) && afterTaps.anchors.some((anchor) => anchor.tick === 44 * 3840))
await page.click('dialog[open] button:has-text("Done")')

// Kept with the song.
await page.reload()
await page.waitForSelector('.song-open')
await page.click('.song-open')
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await page.waitForSelector('.sound-settings', { timeout: 30000 })
if (!(await page.$eval('.sound-settings', (e) => e.open))) await page.click(summary)
await page.waitForSelector('.recording-controls .recording-hint:has-text("Lined up by tapping")', { timeout: 10000 }).catch(() => {})
check('it is kept with the song', (await page.$$('.recording-controls label:has-text("Play the recording")')).length === 1 && (await page.textContent('.recording-controls')).includes('Lined up by tapping'))
await page.screenshot({ path: `${here}recording-sidebar.png`, clip: { x: 0, y: 40, width: 360, height: 700 } })

await page.click('.recording-controls button:has-text("Line up")')
await page.click('dialog[open] button:text-is("Remove it")')
await page.waitForSelector('dialog[open] button:text-is("Add a version without guitar…")')
check('the version without guitar can be removed alone', (await storedBacking()) === null && (await storedRecording()) !== null)
await page.setInputFiles('dialog[open] input[aria-label="Version without guitar"]', backingPath)
await page.waitForSelector('dialog[open] button:text-is("Remove it")', { timeout: 60000 })
page.once('dialog', (dialog) => dialog.accept())
await page.click('dialog[open] button:text-is("Remove")')
await page.waitForSelector('.recording-controls button:has-text("Add a recording")')
check('removing it takes it away, with the version without guitar', (await storedRecording()) === null && (await storedBacking()) === null)

check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(failed === 0 ? `\nAll ${results.length} checks passed` : `\n${failed} of ${results.length} checks failed`)
process.exit(failed === 0 ? 0 : 1)
