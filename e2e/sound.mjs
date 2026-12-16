// Browser checks for choosing the sound a track plays with: the guitar of
// the sample tab is written as a jazz guitar. Needs the dev server on port
// 5199 and the sample tab. `node sound.mjs`
import { chromium } from 'playwright-core'

const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}

const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(process.env.APP_URL ?? 'http://localhost:5199/')
await page.waitForSelector('.library')
await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 90000 })

// Every program change the synthesizer is given, by channel, from now on.
const watch = () =>
  page.evaluate(() => {
    window.__programs = null
    if (window.__watching) return
    window.__watching = true
    window.__riffmaster.api().midiLoad.on((midi) => {
      const out = {}
      for (const track of midi.tracks)
        for (const event of track.events) if (event.type === 192) (out[event.channel] ??= []).push(event.program)
      window.__programs = out
    })
  })
const programsOf = async (label) => {
  await page.waitForFunction(() => window.__programs, null, { timeout: 20000 })
  return page.evaluate((label) => {
    const track = window.__riffmaster.api().score.tracks.find((t) => t.name.includes(label))
    const info = track.playbackInfo
    return { primary: window.__programs[info.primaryChannel], secondary: window.__programs[info.secondaryChannel], written: info.program }
  }, label)
}
const solo = 'select[aria-label^="Sound of"][aria-label*="Guitar Solo"]'

check('no sound choice while the volumes are folded away', (await page.$(solo)) === null)
await page.click('.sidebar-head .toggle')
await page.waitForSelector(solo)
const drums = await page.$('select[aria-label^="Sound of"][aria-label*="Drums"]')
check('drums have no sound choice', drums === null)
const first = await page.$eval(solo, (s) => s.options[s.selectedIndex].textContent)
check('the guitar solo is as written, a jazz guitar', first === 'As written: Jazz Guitar', first)

// Started playing, so the change is heard at once and playback goes on.
await page.click('.play')
await page.waitForFunction(() => document.querySelector('.play')?.getAttribute('aria-label')?.includes('Pause') || window.__riffmaster.api().playerState === 1, null, { timeout: 10000 })
await page.waitForTimeout(1500)
const tickBefore = await page.evaluate(() => window.__riffmaster.api().tickPosition)
await watch()
await page.selectOption(solo, { label: 'Distortion Guitar' })
const changed = await programsOf('Guitar Solo')
check(
  'the synthesizer is given a distortion guitar on both channels',
  changed.primary.every((p) => p === 30) && changed.secondary.every((p) => p === 30),
  JSON.stringify(changed),
)
check('the song itself keeps its jazz guitar', changed.written === 26)
const other = await programsOf('Rhythm Guitar')
check('other tracks keep their sound', other.primary.every((p) => p === 27), JSON.stringify(other))
await page.waitForTimeout(1500)
const after = await page.evaluate(() => ({ tick: window.__riffmaster.api().tickPosition, state: window.__riffmaster.api().playerState }))
check('playback goes on from where it was', after.state === 1 && after.tick > tickBefore, `${tickBefore} → ${JSON.stringify(after)}`)
await page.click('.play')
await page.waitForTimeout(300)

// Remembered with the song.
await page.waitForTimeout(1000)
await page.click('.topbar .button')
await page.waitForSelector('.song-open')
await page.reload()
await page.waitForSelector('.song-open')
await watch()
await page.click('.song-open')
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 90000 })
const reopened = await programsOf('Guitar Solo')
check('the sound is remembered after reopening', reopened.primary.every((p) => p === 30), JSON.stringify(reopened))
if (!(await page.$(solo))) await page.click('.sidebar-head .toggle')
await page.waitForSelector(solo)
const kept = await page.$eval(solo, (s) => s.options[s.selectedIndex].textContent)
check('the choice shows the sound chosen', kept === 'Distortion Guitar', kept)
await page.click('.sidebar-head .toggle')
const detail = await page.evaluate(() => [...document.querySelectorAll('.track-name')].find((e) => e.textContent.includes('Guitar Solo')).textContent)
check('with the volumes folded the track says its sound', detail.includes('Sound: Distortion Guitar'), detail)
await page.click('.sidebar-head .toggle')
await page.waitForSelector(solo)

await watch()
await page.selectOption(solo, { index: 0 })
const back = await programsOf('Guitar Solo')
check('as written gives the jazz guitar back', back.primary.every((p) => p === 26), JSON.stringify(back))
await page.screenshot({ path: new URL('sound.png', import.meta.url).pathname, clip: { x: 0, y: 50, width: 260, height: 700 } })
check('no errors', errors.length === 0, errors.join(' | '))

await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(failed ? `${failed} failed` : 'All passed')
process.exit(failed ? 1 : 0)
