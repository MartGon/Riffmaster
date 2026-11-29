// Find online, and files reaching the app from outside: opened with the installed app, or
// shared to it. Needs the built app on port 5198 (npm run build && node scripts/serve.mjs --port 5198)
// and files fetched by formats.mjs. `node incoming.mjs`. The sites themselves are never contacted.
import { chromium } from 'playwright-core'
import fs from 'node:fs'

const url = process.argv[2] ?? 'http://localhost:5198/'
const out = new URL('.', import.meta.url).pathname
const FILES = ['guitarpro7-serenade.gp', 'guitarpro4-fade-to-black.gp4'].map((name) => `${out}formats/${name}`)
const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true })
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.route(/ultimate-guitar|songsterr|classclef/, (route) => route.fulfill({ body: 'site', contentType: 'text/html' }))
const page = await context.newPage()
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))

// Find online.
await page.goto(url)
await page.waitForSelector('.library-empty')
await page.click('button:has-text("Find online")')
await page.waitForSelector('dialog[open] .tab-sites')
const links = () => page.$$eval('.tab-sites a', (all) => all.map((a) => a.href))
check('with nothing typed the sites open at their front pages', (await links()).every((link) => new URL(link).search === ''))
await page.keyboard.type('Blue & Green #2')
const found = await links()
check('what is typed is searched for on each site', found.length === 3 && found.every((link) => [...new URL(link).searchParams.values()].includes('Blue & Green #2')), found.join(' '))
await page.keyboard.press('Enter')
check('Enter goes on to the sites', await page.evaluate(() => document.activeElement?.matches('.tab-sites a')))
const [site] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')])
await site.waitForLoadState()
check('a site opens in a tab of its own, which cannot reach the app', site.url() === found[0] && (await site.evaluate(() => window.opener === null && document.referrer === '')), site.url())
await site.close()
await page.screenshot({ path: `${out}incoming-dialog.png` })
for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 700 })
  check(`the dialog fits at ${width} px`, await page.$eval('dialog[open]', (d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth))
  await page.screenshot({ path: `${out}incoming-dialog-${width}.png` })
}
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('dialog[open] button:has-text("Add downloaded file")')])
check('the downloaded file is picked from here', (await page.$('dialog[open]')) === null)
await chooser.setFiles(FILES[0])
await page.waitForSelector('.tracks .track', { state: 'attached', timeout: 30000 })
await page.setViewportSize({ width: 1280, height: 800 })
await page.click('text=Library')
await page.waitForSelector('.songs .song-row')
for (const width of [1280, 1024, 800, 390, 320]) {
  await page.setViewportSize({ width, height: 800 })
  // One row where there is room for it, two on a phone.
  const fits = await page.evaluate((rows) => {
    const buttons = [...document.querySelectorAll('.library-head .button')]
    const tops = new Set(buttons.map((b) => Math.round((b.getBoundingClientRect().top + b.getBoundingClientRect().bottom) / 2 / 8)))
    return document.documentElement.scrollWidth <= innerWidth && buttons.every((b) => b.scrollWidth <= b.clientWidth + 1) && tops.size <= rows
  }, width > 480 ? 1 : 2)
  check(`the library's buttons fit at ${width} px`, fits)
  await page.screenshot({ path: `${out}incoming-library-${width}.png`, clip: { x: 0, y: 0, width, height: 320 } })
}
await page.setViewportSize({ width: 1280, height: 800 })

// Shared: the service worker takes the post, as the phone would send it.
await page.evaluate(async () => {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  await navigator.serviceWorker.ready
  if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
})
const share = async (files) => {
  await page.evaluate(() => {
    const form = document.createElement('form')
    form.action = '/share'
    form.method = 'post'
    form.enctype = 'multipart/form-data'
    const input = Object.assign(document.createElement('input'), { id: 'share-files', type: 'file', name: 'files', multiple: true })
    form.append(input)
    document.body.append(form)
  })
  await page.setInputFiles('#share-files', files)
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => document.querySelector('form[action="/share"]').submit())])
}
const kept = () => page.evaluate(async () => (await (await caches.open('shared-files')).keys()).length)
await share([{ name: 'Één riff #1.gp4', mimeType: 'application/octet-stream', buffer: fs.readFileSync(FILES[1]) }])
const opened = await page.waitForSelector('.tracks .track', { timeout: 30000 }).then(() => true, () => false)
check('a shared file is added and opened', opened)
check('the address is tidy again, and nothing is left waiting', new URL(page.url()).search === '' && (await kept()) === 0, page.url())
await page.click('text=Library')
await page.waitForSelector('.songs .song-row')
check('both songs are in the library', (await page.$$('.song-row')).length === 2)
await share(FILES)
await page.waitForSelector('.songs .song-row')
await page.waitForTimeout(1500)
check('sharing files already there adds nothing', (await page.$$('.song-row')).length === 2)
await share([])
await page.waitForSelector('.error', { timeout: 8000 }).catch(() => {})
check('a share without a file is said so', /could not be received/.test((await page.textContent('.error').catch(() => '')) ?? ''))
await page.reload()
await page.waitForSelector('.songs .song-row')
check('and a reload does not say it again', (await page.$('.error')) === null)

// Opened with the app: the browser hands over file handles.
await page.addInitScript(() => {
  const queue = { setConsumer: (consumer) => { window.__launch = consumer } }
  Object.defineProperty(window, 'launchQueue', { value: queue, configurable: true })
})
await page.reload()
await page.waitForSelector('.songs .song-row')
await page.evaluate((bytes) => window.__launch({ files: [{ getFile: async () => new File([new Uint8Array(bytes)], 'again.gp') }] }), [...fs.readFileSync(FILES[0])])
check('a file opened with the app opens in the player', await page.waitForSelector('.tracks .track', { timeout: 30000 }).then(() => true, () => false))
await page.evaluate(() => window.__launch({ files: [{ getFile: async () => { throw new Error('gone') } }] }))
await page.waitForSelector('.error', { timeout: 5000 }).catch(() => {})
check('one that cannot be read is said so', /could not be opened/.test((await page.textContent('.error').catch(() => '')) ?? ''))
await page.evaluate(() => window.__launch({ files: [] }))

const cdp = await context.newCDPSession(page)
const manifest = await cdp.send('Page.getAppManifest')
check('the browser accepts the manifest', manifest.errors.length === 0, manifest.errors.map((e) => e.message).join('; '))
check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
