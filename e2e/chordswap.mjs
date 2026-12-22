// Chord swap: whole runs against a synthesized guitar through a fake microphone.
// Needs the dev server on port 5199. `node chordswap.mjs`
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { synthesize } from '../src/practice/synth.ts'

const out = new URL('.', import.meta.url).pathname
const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const RATE = 48000
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
function writeWav(file, samples) {
  const data = Buffer.alloc(44 + samples.length * 2)
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22)
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2)
  fs.writeFileSync(file, data)
}

const CHORDS = { Am: [45, 52, 57, 60, 64], C: [48, 52, 55, 60, 64], 'Am without C': [45, 52, 57, 64] }
// Six changes, a chord struck twice, and one strum with a note missing before it is played right.
const played = ['Am', 'C', 'Am', 'Am', 'C', 'Am without C', 'Am', 'C', 'Am']
const FIRST = 6, GAP = 1.5
const notes = played.flatMap((name, i) =>
  CHORDS[name].map((midi, string) => ({ timeSec: FIRST + i * GAP + string * 0.012, midi, durationSec: GAP - string * 0.012 - 0.02 })),
)
const wav = `${out}take-chordswap.wav`
writeWav(wav, synthesize(notes, RATE, 50, { noiseFloor: 0.001 }))

const browser = await chromium.launch({
  executablePath: '/usr/bin/brave-browser', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
})
const context = await browser.newContext({ viewport: { width: 390, height: 780 }, permissions: ['microphone'] })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const openDialog = async () => {
  await page.waitForSelector('.library')
  await page.click('.action-menu button:has-text("Exercises")')
  await page.click('.action-menu-list button:has-text("Chord swap")')
  await page.waitForSelector('.chord-swap form')
}
const select = (n) => `.chord-swap select >> nth=${n}`
const pair = async () => [await page.inputValue(select(0)), await page.inputValue(select(1))].join()
await page.goto(APP)
await openDialog()
check('it starts with Am and C for a minute', (await pair()) === 'Am,C' && (await page.inputValue(select(2))) === '60')
check('both chords are drawn', (await page.$$('.chord-swap-choice .chord-diagram')).length === 2)
await page.selectOption(select(0), 'C')
check('the other chord chosen again turns the pair round', (await pair()) === 'C,Am', await pair())
await page.selectOption(select(0), 'Am')
await page.selectOption(select(2), '30')
await page.screenshot({ path: `${out}chordswap-setup.png` })

/** One run from the button to the results, noting what was said on the way. */
const run = async (button) => {
  await page.evaluate(() => {
    window.__said = new Set()
    window.__clock = setInterval(() => window.__said.add(document.querySelector('.chord-swap-status')?.textContent.trim()), 50)
  })
  await page.click(`.chord-swap button:has-text("${button}")`)
  await page.waitForSelector('.chord-swap-stage', { timeout: 9000 })
  check('the first chord is asked for', (await page.textContent('.chord-swap-card[aria-current="true"] strong')) === 'Am')
  await page.waitForFunction(() => /^1 swap$/.test(document.querySelector('.find-note-score')?.textContent ?? ''), null, { timeout: 9000 })
  check('a change counts, and the other chord is asked for', (await page.textContent('.chord-swap-card[aria-current="true"] strong')) === 'Am')
  await page.screenshot({ path: `${out}chordswap-game.png` })
  await page.waitForSelector('.find-note-results', { timeout: 40000 })
  const said = await page.evaluate(() => { clearInterval(window.__clock); return [...window.__said] })
  return { said, text: (await page.textContent('.find-note-results')).replace(/\s+/g, ' ') }
}
const first = await run('Start')
check('six swaps are counted, and the chord struck twice once', /^6swaps between Am and C in 30 seconds/.test(first.text), first.text.slice(0, 140))
check('they are given per minute', first.text.includes('Per minute12'), first.text.match(/Per minute\d+/)?.[0] ?? '')
check('a chord struck again is said to be the same', first.said.includes('Still Am. Now C.'), first.said.join(' | '))
check('a strum with a note missing says which', first.said.includes('Almost: C did not ring.') && first.text.includes('Unclear strums1'))
check('focus moves to the results', await page.evaluate(() => !!document.activeElement?.closest('.find-note-results')))
const second = await run('Go again')
check('the next run is set against the last', second.text.includes('Last time12'), second.text.slice(0, 140))
check('and both are drawn', (await page.$$('.find-note-results .trend-point')).length === 2)
await page.screenshot({ path: `${out}chordswap-results.png` })

await page.reload()
await openDialog()
check(
  'chords, time and results are remembered',
  (await pair()) === 'Am,C' && (await page.inputValue(select(2))) === '30' && /2 runs · best 12 a minute/.test(await page.textContent('.chord-swap-progress')),
)
await page.selectOption(select(1), 'G')
check('another pair has no results yet', (await page.$('.chord-swap-progress')) === null)
await page.click('.chord-swap-others summary')
const listed = await page.textContent('.chord-swap-others li')
check('the pairs played are listed', /Am and C\s*12 → 12 a minute/.test(listed), listed)
await page.click('.chord-swap-others button')
check('and choosing one brings it back', (await pair()) === 'Am,C')
for (const [width, height] of [[320, 568], [390, 780], [667, 375], [844, 390]]) {
  await page.setViewportSize({ width, height })
  await page.$eval('.chord-swap', (e) => { e.scrollTop = 0 })
  check(`the dialog fits, with Start in view, at ${width}x${height}`, await page.evaluate(() => {
    const dialog = document.querySelector('.chord-swap')
    const start = dialog.querySelector('button[type=submit]')
    const box = start.getBoundingClientRect()
    return dialog.scrollWidth <= dialog.clientWidth + 1 && box.bottom <= innerHeight - 8 && start.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 2))
  }))
}
await page.setViewportSize({ width: 667, height: 375 })
await page.click('.chord-swap button:has-text("Start")')
await page.waitForSelector('.chord-swap-stage', { timeout: 9000 })
check('Stop is in view on a phone held sideways', await page.$eval('.chord-swap button:has-text("Stop")', (e) => e.getBoundingClientRect().bottom <= innerHeight))
await page.screenshot({ path: `${out}chordswap-sideways.png` })
await page.click('.chord-swap button:has-text("Stop")')
await page.waitForSelector('.chord-swap form')
check('a run stopped early is not kept', /2 runs/.test(await page.textContent('.chord-swap-progress')))
await page.setViewportSize({ width: 390, height: 780 })
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
check('Escape closes it', (await page.$('.chord-swap')) === null)
await page.screenshot({ path: `${out}chordswap-library.png` })
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
