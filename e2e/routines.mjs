// Routines: picked on the practice card instead of today's plan, followed
// step by step like the plan, ticked off by takes, remembered, and deleted.
// Needs the dev server (APP_URL, default port 5199) and samples/californication.gp.
import { chromium } from 'playwright-core'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const SAMPLE = new URL('../samples/californication.gp', import.meta.url).pathname
const SHOTS = process.env.SHOTS ?? new URL('.', import.meta.url).pathname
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
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['microphone'] })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('dialog', (dialog) => dialog.accept())

const put = (store, records) =>
  page.evaluate(
    ([name, list]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('riffmaster')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(name, 'readwrite')
          for (const record of list) tx.objectStore(name).put(record)
          tx.oncomplete = () => { open.result.close(); resolve() }
          tx.onerror = () => reject(tx.error)
        }
      }),
    [store, records],
  )
const read = (store, key) =>
  page.evaluate(
    ([name, id]) =>
      new Promise((resolve) => {
        const open = indexedDB.open('riffmaster')
        open.onsuccess = () => {
          const get = id ? open.result.transaction(name).objectStore(name).get(id) : open.result.transaction(name).objectStore(name).getAll()
          get.onsuccess = () => { open.result.close(); resolve(get.result) }
        }
      }),
    [store, key],
  )
const playerReady = () => page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
const toLibrary = async () => {
  await page.click('.topbar .button')
  await page.waitForSelector('.plan')
}
const loopState = () =>
  page.evaluate(() => {
    const api = window.__riffmaster.api()
    const cache = api.tickCache
    const range = api.playbackRange
    const bar = (tick) => cache.masterBars.find((b) => tick >= b.start && tick < b.end)?.masterBar.index
    return { looping: api.isLooping, first: range && bar(range.startTick), last: range && bar(range.endTick - 1), speed: api.playbackSpeed, track: api.tracks[0].index }
  })

await page.goto(APP)
await page.waitForSelector('.library-empty')
await page.setInputFiles('input[type=file]', SAMPLE)
await page.waitForSelector('.play')
await playerReady()
await page.waitForTimeout(600)
await toLibrary()
check('without routines the card is today\'s practice, with no picker', (await page.$('.plan-pick')) === null && (await page.textContent('.plan h2')).includes("Today"))

const [song] = (await read('songs')).filter((s) => s.artist !== 'Exercise')
const now = Date.now()
const routine = {
  id: 'r-gig', name: 'Gig prep', description: 'Tighten the chorus before Friday.', author: 'Claude',
  createdAt: now, updatedAt: now, deletedAt: null,
  steps: [
    { id: 'x-spider', kind: 'warmup', songId: null, title: 'Spider: one finger per fret', exercise: { id: 'spider', fileName: 'exercise-spider-5-1234.gp' }, trackIndex: null, bars: null, speed: null, minutes: 3, note: 'Loose hands.' },
    { id: 'chorus', kind: 'focus', songId: song.id, title: song.title, trackIndex: 3, bars: { first: 36, last: 39 }, speed: 0.75, minutes: 8, note: 'Land the slides on the beat.' },
    { id: 'intro', kind: 'review', songId: song.id, title: song.title, trackIndex: 4, bars: { first: 0, last: 3 }, speed: null, minutes: 4, note: '' },
  ],
}
await put('routines', [routine])
await page.reload()
await page.waitForSelector('.plan-pick')
check('a routine adds a picker to the card', (await page.$$eval('.plan-pick option', (list) => list.map((o) => o.textContent))).join() === "Today's practice,Gig prep")
await page.selectOption('.plan-pick', 'r-gig')
await page.waitForFunction(() => document.querySelector('.plan-about'))
const card = await page.textContent('.plan')
check('the routine shows its steps, what it is for and who made it', card.includes('Bars 37–40 · 75% tempo') && card.includes('Land the slides') && card.includes('Made by Claude') && card.includes('Tighten the chorus'), card.slice(0, 200))
check('its length is the sum of its steps', (await page.textContent('.plan-minutes')).includes('15 min'))
check('it has a delete link', (await page.$('.plan-foot .link-button')) !== null)
await page.screenshot({ path: `${SHOTS}/routine-desktop.png`, clip: await (await page.$('.plan')).boundingBox() })

await page.click('.plan-step:has(.plan-kind.focus) button')
await page.waitForSelector('.plan-bar')
await playerReady()
await page.waitForFunction(() => window.__riffmaster.api().playbackRange !== null, null, { timeout: 30000 })
const loop = await loopState()
check('a routine step opens its track, bars on a loop and tempo', loop.looping && loop.first === 36 && loop.last === 39 && loop.speed === 0.75 && loop.track === 3, JSON.stringify(loop))
check('the bar counts the routine\'s steps', (await page.textContent('.plan-bar')).includes('2/3 Focus'), await page.textContent('.plan-bar'))
const saved = (await read('songs', song.id)).settings
check('the step does not change what the song opens with', saved.speed === 1 && saved.trackIndex !== 3, JSON.stringify(saved))

await put('takes', [{
  id: 'rt1', songId: song.id, at: Date.now(), trackIndex: 3, speed: 0.75, startBar: 36, endBar: 39,
  scored: 16, onTime: 14, early: 1, late: 1, missed: 0, accuracy: 1, bars: { 36: { scored: 4, missed: 0, offTime: 1 } }, trainer: false,
}])
await page.reload()
await page.waitForSelector('.plan-pick')
check('the chosen routine is remembered after a reload', (await page.$eval('.plan-pick', (s) => s.value)) === 'r-gig')
await page.waitForSelector('.plan-step.done')
check('a take covering its bars ticks the step off', (await page.textContent('.plan-step.done')).includes('Bars 37–40'))
check('progress counts it', (await page.textContent('.plan-progress')).includes('1 of 3'))

await page.click('.plan .button.primary')
await page.waitForSelector('.plan-bar')
await playerReady()
await page.waitForFunction(() => /Exercise/.test(document.querySelector('.song-artist')?.textContent ?? ''), null, { timeout: 30000 })
check('Continue starts with the warm-up exercise, adding it', (await page.textContent('.plan-bar')).includes('1/3 Warm-up'))
await page.click('.plan-bar .toggle')
await page.waitForFunction(() => document.querySelector('.plan-bar')?.textContent.includes('3/3'), null, { timeout: 20000 })
await playerReady()
check('Skip goes on to the step after the one already done', true)
await page.click('.plan-bar .icon-button')
await toLibrary()

await page.setViewportSize({ width: 390, height: 800 })
await page.waitForTimeout(300)
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
check('the card fits a phone', overflow <= 0, `${overflow}px wider`)
await page.screenshot({ path: `${SHOTS}/routine-phone.png`, clip: await (await page.$('.plan')).boundingBox() })
await page.setViewportSize({ width: 1280, height: 900 })

await page.click('.plan-foot .link-button')
await page.waitForFunction(() => !document.querySelector('.plan-pick'))
check('deleting goes back to today\'s plan', (await page.textContent('.plan h2')).includes('Today'))
const marker = await read('routines', 'r-gig')
const outbox = await read('outbox', 'routine:r-gig')
check('the deletion is kept as a marker and waits to be synced', marker.deletedAt !== null && marker.steps.length === 0 && outbox !== undefined)

check('no errors on the page', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(failed ? `${failed} FAILED` : 'ALL PASSED')
process.exit(failed ? 1 : 0)
