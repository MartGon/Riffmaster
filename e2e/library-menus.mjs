// The library's two menus, Exercises and Add a tab: what they offer, that they stay on the
// screen at every width, and the keyboard. Needs the dev server on port 5199; no tab file.
// `node library-menus.mjs`
import { chromium } from 'playwright-core'

const out = new URL('.', import.meta.url).pathname
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true })
const page = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const button = (name) => `.action-menu > button:has-text("${name}")`
const item = (name) => `.action-menu-list button:has-text("${name}")`
const offered = () => page.$$eval('.action-menu-list:not([hidden]) strong', (all) => all.map((e) => e.textContent).join())
const inView = () =>
  page.$eval('.action-menu-list:not([hidden])', (e) => {
    const box = e.getBoundingClientRect()
    return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth
  })

await page.goto(process.env.APP_URL ?? 'http://localhost:5199/')
await page.waitForSelector('.library-empty')
check('an empty library shows the ways to add a tab', (await page.$$eval('.library-buttons > button', (all) => all.map((e) => e.textContent.trim()).join())) === 'Add files,Find online,New tab')
for (const width of [320, 390, 1280]) {
  await page.setViewportSize({ width, height: 780 })
  await page.click(button('Exercises'))
  check(`its menu is on the screen at ${width} px`, await inView())
  await page.screenshot({ path: `${out}library-menus-empty-${width}.png` })
  await page.keyboard.press('Escape')
}

// Two exercises, so there is a list below the menus.
for (let i = 1; i <= 2; i++) {
  await page.click(button('Exercises'))
  await page.click(item('Scales and drills'))
  await page.waitForSelector('dialog[open] select[name=exercise]')
  await page.selectOption('dialog[open] select[name=exercise]', { index: i })
  await page.click('dialog[open] button[type=submit]')
  await page.waitForSelector('.play')
  await page.click('.topbar .button')
  await page.waitForSelector('.library-head')
}
for (const width of [320, 390, 800, 1280]) {
  await page.setViewportSize({ width, height: 780 })
  for (const [name, expected] of [
    ['Exercises', 'Scales and drills,Find the note,Chord swap'],
    ['Add a tab', 'Add files,Find online,New tab'],
  ]) {
    await page.click(button(name))
    check(`${name} opens on the screen at ${width} px`, (await offered()) === expected && (await inView()), await offered())
    await page.screenshot({ path: `${out}library-menus-${name === 'Exercises' ? 'exercises' : 'add'}-${width}.png` })
    // Beside the menu, over the list of songs.
    await page.mouse.click(12, 760)
    check('a click beside it only closes it', (await offered()) === '' && (await page.$('.library-head')) !== null)
  }
}

await page.focus(button('Exercises'))
await page.keyboard.press('Enter')
await page.keyboard.press('Tab')
check('the keyboard goes into the menu', await page.evaluate(() => /Scales and drills/.test(document.activeElement?.textContent ?? '')))
await page.keyboard.press('Escape')
const onButton = () => page.evaluate(() => document.activeElement?.textContent?.trim())
check('Escape closes it and goes back to the button', (await offered()) === '' && (await onButton()) === 'Exercises', await onButton())
await page.click(button('Exercises'))
await page.click(item('Chord swap'))
await page.waitForSelector('dialog.chord-swap')
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
check('closing what it opened goes back to the button', (await page.$('dialog[open]')) === null && (await onButton()) === 'Exercises', await onButton())
await page.click(button('Add a tab'))
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(item('Add files'))])
check('Add files opens the file picker', chooser !== null)
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
