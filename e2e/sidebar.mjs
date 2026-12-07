// The sidebar: sound and tuning folded away, the sections, and the tracks, whose heading stays
// in sight; the sections and the tracks fold, and on a wide screen the panel can be put away.
// Dev server on 5199; needs the sample tab. `node sidebar.mjs [url]`
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? process.env.APP_URL ?? 'http://localhost:5199/'
const out = new URL('.', import.meta.url).pathname
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true })
const errors = []
const ready = (page) => page.waitForFunction(() => document.querySelector('.play') && !document.querySelector('.play').disabled, null, { timeout: 60000 })
const summary = '.sound-settings > summary'
const said = (page) => page.$eval(summary, (e) => e.textContent.trim())
const inView = (page, selector) =>
  page.$eval(selector, (e) => {
    const box = e.getBoundingClientRect()
    const list = e.closest('.sidebar').getBoundingClientRect()
    return box.top >= list.top - 1 && box.bottom <= list.bottom + 1
  })
const pressInPlace = async (page, selector) => {
  const box = await page.$eval(selector, (e) => {
    const b = e.getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })
  await page.mouse.click(box.x, box.y)
}
const scroll = (page, end) => page.$eval('.sidebar', (e, end) => { e.scrollTop = end ? e.scrollHeight : 0 }, end)

for (const [label, width, height] of [['desktop', 1280, 800], ['phone', 390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(url)
  await page.waitForSelector('.library')
  await page.setInputFiles('input[type=file]', new URL('../samples/californication.gp', import.meta.url).pathname)
  await ready(page)
  await page.waitForTimeout(500)
  check(`${label}: the title and the artist are whole`, await page.$$eval('.song > *', (all) => all.length === 2 && all.every((e) => e.scrollWidth <= Math.ceil(e.getBoundingClientRect().width))))
  if (label === 'phone') {
    await page.setViewportSize({ width: 667, height: 375 })
    await page.waitForTimeout(500)
    check('sideways: beside the position, the title and the artist are whole', (await page.$('.topbar input[aria-label="Position"]')) !== null && (await page.$$eval('.song > *', (all) => all.every((e) => e.scrollWidth <= Math.ceil(e.getBoundingClientRect().width)))))
    const before = await page.textContent('.topbar .time')
    await page.click('.topbar input[aria-label="Position"]')
    await page.waitForTimeout(300)
    check('sideways: the position can be moved', (await page.textContent('.topbar .time')) !== before)
    await page.focus('.topbar input[aria-label="Position"]')
    await page.keyboard.press('Home')
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(500)
  }
  if (label === 'phone') await page.click('.tracks-toggle')
  await page.waitForTimeout(300)
  check(`${label}: sound and tuning are folded, with nothing to say`, !(await page.isVisible('.tuning-picker')) && (await said(page)) === 'Sound and tuning')
  check(`${label}: the sections come first`, await inView(page, '.section:nth-child(10)'))
  check(`${label}: the Tracks heading is in sight, naming the track`, (await inView(page, '.sidebar-head')) && /Rhythm Guitar/.test(await page.textContent('.sidebar-now')))
  await page.screenshot({ path: `${out}sidebar-${label}.png` })
  // Pressed where it is, as a finger or a mouse does: page.click scrolls the list first.
  await pressInPlace(page, '.sidebar-jump')
  await page.waitForTimeout(200)
  check(`${label}: it leads to the tracks`, (await inView(page, '.track:nth-child(1)')) && (await inView(page, '.sidebar-head')))
  await scroll(page, false)
  await page.click('.sidebar-head .toggle')
  await page.waitForTimeout(200)
  check(`${label}: Volumes shows the sliders, in sight`, (await page.$$('.track-volume')).length === (await page.$$('.track')).length && (await inView(page, '.track:nth-child(1) .track-volume')))
  await scroll(page, false)
  await page.waitForTimeout(100)
  await page.$eval('.sidebar-head .toggle', (e) => e.click())
  await page.waitForTimeout(200)
  check(`${label}: pressed again out of sight, it goes to them instead of hiding them`, (await page.$('.track-volume')) !== null && (await inView(page, '.track:nth-child(1) .track-volume')))
  await page.focus('.track:nth-child(2) .track-volume input')
  await page.keyboard.press('ArrowLeft')
  await page.click('.sidebar-head .toggle')
  check(`${label}: hidden again, a changed volume is still said`, (await page.$('.track-volume')) === null && /Volume 95%/.test(await page.textContent('.track:nth-child(2)')))
  await scroll(page, true)
  check(
    `${label}: the heading does not sit on the last track`,
    await page.evaluate(() => {
      const row = document.querySelector('.track:last-child').getBoundingClientRect()
      const head = document.querySelector('.sidebar-head').getBoundingClientRect()
      return head.bottom <= row.top || head.top >= row.bottom
    }),
  )
  await scroll(page, false)
  await page.click(summary)
  await page.selectOption('.tuning-picker select', '-1')
  await page.selectOption('.guitar-setup .tuning-picker select', '2')
  await page.focus('.master-volume input')
  await page.keyboard.press('ArrowLeft')
  // The list of strings inside folds on its own.
  await page.click('.string-tuning summary')
  await page.waitForTimeout(200)
  check(`${label}: unfolding the strings works`, await page.isVisible('.string-row'))
  await page.click('.string-tuning summary')
  await page.waitForTimeout(800)
  check(`${label}: and leaves the rest unfolded`, await page.isVisible('.master-volume'))
  await scroll(page, false)
  await page.click(summary)
  await page.waitForTimeout(200)
  check(`${label}: folded, it says what differs`, /volume 95%, E♭ standard, capo 2/.test(await said(page)), await said(page))
  if (label === 'desktop') {
    // Clicked, as above, it leaves Space to the song.
    await page.keyboard.press('Space')
    check('desktop: Space plays after a click on it', (await page.waitForSelector('.play[aria-label="Pause"]', { timeout: 5000 }).then(() => true, () => false)) && !(await page.isVisible('.master-volume')))
    await page.keyboard.press('Space')
    await page.waitForSelector('.play[aria-label="Play"]')
  }
  await page.focus('.sidebar-jump')
  for (let i = 0; i < 60 && !(await page.evaluate(() => document.activeElement.matches('.sound-settings > summary'))); i++) await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  check(`${label}: Space unfolds it`, await page.isVisible('.master-volume'))
  await page.waitForTimeout(600)
  await page.reload()
  await page.click('.song-open')
  await ready(page)
  if (label === 'phone') await page.click('.tracks-toggle')
  await page.waitForTimeout(300)
  check(`${label}: it stays unfolded on the next visit`, await page.isVisible('.master-volume'))
  check(`${label}: no sideways scrolling`, await page.$eval('.sidebar', (e) => e.scrollWidth <= e.clientWidth))

  // The sections and the tracks fold away, each heading still naming where the song is.
  await page.click(summary)
  await scroll(page, false)
  await page.click('.sidebar-fold')
  await page.waitForTimeout(200)
  check(`${label}: the sections fold away, naming the one the song is in`, (await page.$$('.section')).length === 0 && (await page.textContent('.sidebar-fold')).includes('Intro'))
  await page.click('.sidebar-jump')
  await page.waitForTimeout(200)
  check(`${label}: so do the tracks, naming the one shown`, (await page.$$('.track')).length === 0 && /Rhythm Guitar/.test(await page.textContent('.sidebar-head .sidebar-now')))
  await page.screenshot({ path: `${out}sidebar-folded-${label}.png` })
  await page.click('.sidebar-head .toggle')
  await page.waitForTimeout(300)
  check(`${label}: Volumes unfolds the tracks to show them`, (await page.$$('.track-volume')).length > 0 && (await inView(page, '.track:nth-child(1)')))
  await page.click('.sidebar-head .toggle')
  await page.waitForTimeout(600)
  await page.reload()
  await page.click('.song-open')
  await ready(page)
  if (label === 'phone') await page.click('.tracks-toggle')
  await page.waitForTimeout(300)
  check(`${label}: folded sections stay folded on the next visit`, (await page.$$('.section')).length === 0 && (await page.$$('.track')).length > 0)
  await page.click('.sidebar-fold')
  await page.waitForTimeout(200)
  check(`${label}: and unfold again`, (await page.$$('.section')).length > 0)

  if (label === 'desktop') {
    const before = await page.$eval('.viewport', (e) => e.clientWidth)
    await page.click('.tracks-toggle')
    await page.waitForTimeout(1000)
    const after = await page.$eval('.viewport', (e) => e.clientWidth)
    check('desktop: the panel can be put away, giving the tab its room', !(await page.isVisible('.sidebar')) && after >= before + 200, `${before} → ${after} px`)
    await page.screenshot({ path: `${out}sidebar-hidden-desktop.png` })
    await page.waitForTimeout(400)
    await page.reload()
    await page.click('.song-open')
    await ready(page)
    await page.waitForTimeout(300)
    check('desktop: it stays away on the next visit', !(await page.isVisible('.sidebar')))
    await page.click('.tracks-toggle')
    await page.waitForTimeout(300)
    check('desktop: and comes back', await page.isVisible('.sidebar'))
  }
  await context.close()
}
check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
