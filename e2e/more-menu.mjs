// The controls on a small screen: five with their names, and the rest in the More menu.
// Dev server on 5199; needs no tab file. `node more-menu.mjs [url]`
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
const openExercise = async (context) => {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(url)
  await page.waitForSelector('.library')
  await page.click('.action-menu button:has-text("Exercises")')
  await page.click('.action-menu-list button:has-text("Scales and drills")')
  await page.click('dialog[open] button.primary')
  await page.waitForSelector('.play')
  await page.waitForFunction(() => !document.querySelector('.play').disabled, null, { timeout: 60000 })
  return page
}
const more = '.more > .toggle'
const isOpen = (page) => page.$eval('.more-menu', (e) => !e.hidden)

const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] })
const page = await openExercise(context)
check('five controls are in the row', (await page.$$('.compact > *')).length === 5)
check('the menu is closed', !(await isOpen(page)) && (await page.getAttribute(more, 'aria-expanded')) === 'false')
await page.click(more)
const names = await page.$$eval('.more-menu .toggle', (all) => all.map((e) => e.textContent.trim()))
check('it has the rest, by name', names.join() === 'Notation,Fretboard,Chords,Fingering,Tuner,Foot pedal,Edit', names.join())
await page.screenshot({ path: `${out}more-menu.png` })
await page.click('.more-menu button[title="Fretboard"]')
check('choosing one does it and closes the menu', (await page.waitForSelector('.fretboard').then(() => true)) && !(await isOpen(page)))
check('More says one is on', (await page.getAttribute(more, 'aria-label')) === 'More, 1 on' && (await page.textContent('.more-on')) === '1', await page.getAttribute(more, 'aria-label'))
await page.click(more)
await page.click('.more-menu button[title="Fretboard"]')
check('and no longer, once off', (await page.textContent(more)) === 'More')
await page.click(more)
const before = await page.$eval('input[aria-label="Position"]', (e) => Number(e.value))
const tab = await page.$eval('.score', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.75, y: r.top + 150 } })
await page.mouse.click(tab.x, tab.y)
await page.waitForTimeout(300)
check('a tap on the tab closes it, and leaves the position alone', !(await isOpen(page)) && (await page.$eval('input[aria-label="Position"]', (e) => Number(e.value))) === before)
await page.mouse.click(tab.x, tab.y)
await page.waitForTimeout(300)
check('the next tap moves it', (await page.$eval('input[aria-label="Position"]', (e) => Number(e.value))) !== before)
await page.click(more)
await page.click('button[title="Loop (L)"]')
check('a tap on another control closes it and works', !(await isOpen(page)) && (await page.getAttribute('button[title="Loop (L)"]', 'aria-pressed')) === 'true')
await page.click('button[title="Loop (L)"]')
await page.click(more)
await page.keyboard.press('Escape')
check('Escape closes it', !(await isOpen(page)))

// With the keyboard.
await page.focus(more)
await page.keyboard.press('Enter')
await page.keyboard.press('Tab')
check('Tab goes into the menu', await page.evaluate(() => document.activeElement?.title === 'Notation'))
await page.keyboard.press('Escape')
check('Escape gives the keyboard back to More', await page.evaluate(() => document.activeElement?.title === 'More'))
await page.keyboard.press('Enter')
// Notation, Fretboard, Chords, Fingering, Tuner, Foot pedal.
for (let i = 0; i < 6; i++) await page.keyboard.press('Tab')
await page.keyboard.press('Enter')
await page.waitForSelector('dialog[open]')
await page.keyboard.press('Escape')
await page.waitForSelector('dialog[open]', { state: 'detached' })
await page.waitForTimeout(100)
check('closing the dialog opened from it does too', await page.evaluate(() => document.activeElement?.title === 'More'))
await page.keyboard.press('Enter')
await page.keyboard.press('Shift+Tab')
check('leaving it with Tab closes it', !(await isOpen(page)))

// With the mouse or a finger, Space still plays.
await page.click(more)
await page.click('.more-menu button[title="Fingering"]')
await page.keyboard.press('Space')
check('Space plays after a choice', await page.waitForSelector('.play[aria-label="Pause"]', { timeout: 5000 }).then(() => true, () => false))
check('and leaves the menu closed', !(await isOpen(page)))
await page.keyboard.press('Space')
await page.waitForSelector('.play[aria-label="Play"]')

await page.click(more)
await page.evaluate(() => document.activeElement.blur())
await page.keyboard.press('PageDown')
await page.waitForSelector('.play[aria-label="Pause"]')
check('it closes as the pedal starts the song', !(await isOpen(page)))
await page.keyboard.press('PageDown')
await page.waitForSelector('.play[aria-label="Play"]')

await page.click(more)
await page.click('.more-menu button[title="Tuner"]')
await page.waitForSelector('.tuner')
await page.focus('button[aria-label="Close the tuner"]')
await page.keyboard.press('Enter')
check('closed with the keyboard, the tuner leaves it on More', await page.evaluate(() => document.activeElement?.title === 'More'))
await page.click(more)
await page.click('.more-menu button[title="Tuner"]')
await page.waitForSelector('.tuner')
await page.click('button[aria-label="Close the tuner"]')
check('the tuner closes from its own button', (await page.$('.tuner')) === null)
await page.click(more)
await page.click('.more-menu button[title="Edit"]')
check('the editor opens', await page.waitForSelector('.editor', { timeout: 5000 }).then(() => true, () => false))
await page.click(more)
await page.click('.more-menu button[title="Edit"]')

// Selecting bars, whose button changes its name.
await page.click('button[aria-label="Select bars"]')
for (const [width, height] of [[690, 1024], [480, 800], [390, 844], [360, 780], [320, 640], [932, 430], [844, 390], [667, 375]]) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(300)
  if (!(await isOpen(page))) await page.click(more)
  const fit = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.compact .toggle')].filter((e) => !e.closest('.more-menu'))
    const menu = document.querySelector('.more-menu').getBoundingClientRect()
    return {
      page: document.documentElement.scrollWidth <= innerWidth,
      line: new Set(row.map((e) => Math.round(e.getBoundingClientRect().top))).size === 1,
      whole: row.every((e) => {
        const button = e.getBoundingClientRect()
        const label = e.querySelector('.toggle-label').getBoundingClientRect()
        return button.right <= innerWidth && label.left >= button.left && label.right <= button.right
      }),
      menu: menu.left >= 0 && menu.right <= innerWidth && menu.top >= 0,
      height: Math.round(document.querySelector('.transport').getBoundingClientRect().height),
      seek: Math.round(document.querySelector('input[aria-label="Position"]').getBoundingClientRect().width),
      tempo: Math.round(document.querySelector('input[aria-label="Tempo"]').getBoundingClientRect().width),
    }
  })
  check(`at ${width}x${height} all of it fits`, fit.page && fit.line && fit.whole && fit.menu && (height > 500 ? width > 480 || fit.height <= 144 : fit.height <= 48), JSON.stringify(fit))
  // On the smallest phone, and sideways, the tempo has only its − and +.
  check(`at ${width}x${height} the sliders are long enough to set`, fit.seek >= (height > 500 ? width * 0.5 : 140) && (height <= 500 || width < 360 || fit.tempo >= 60), `position ${fit.seek}, tempo ${fit.tempo}`)
}
// A small window, or half a phone's screen, is short without being sideways.
for (const [width, height] of [[320, 480], [360, 400], [412, 450], [540, 400], [560, 400]]) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(300)
  const fit = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth <= innerWidth,
    title: Math.round(document.querySelector('.song').getBoundingClientRect().width),
    seek: Math.round(document.querySelector('input[aria-label="Position"]').getBoundingClientRect().width),
    tab: Math.round(document.querySelector('.viewport').getBoundingClientRect().height),
  }))
  check(`at ${width}x${height} nothing runs off the screen`, fit.page && fit.title >= 70 && fit.seek >= 100, JSON.stringify(fit))
}
for (const [width, height] of [[700, 1000], [768, 1024], [820, 1180], [1024, 768], [1279, 800]]) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(300)
  const fit = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.toggles .toggle')]
    return {
      menu: document.querySelector('.more') !== null,
      count: row.length,
      line: new Set(row.map((e) => Math.round(e.getBoundingClientRect().top))).size === 1,
      whole: row.every((e) => {
        const button = e.getBoundingClientRect()
        const label = e.querySelector('.toggle-label').getBoundingClientRect()
        return button.right <= innerWidth && label.left >= button.left && label.right <= button.right
      }),
    }
  })
  check(`at ${width}x${height} all the controls are on one line, with no menu`, !fit.menu && fit.count === 11 && fit.line && fit.whole, JSON.stringify(fit))
}
await page.setViewportSize({ width: 1280, height: 800 })
await page.waitForTimeout(300)
check('on a large screen everything is in the row', (await page.$('.more')) === null && (await page.$$('.toggles .toggle')).length === 11)
check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
