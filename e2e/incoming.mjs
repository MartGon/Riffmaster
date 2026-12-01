// Find online, and files reaching the app from outside: opened with the installed app, or
// shared to it. Needs the built app on port 5198 (npm run build && node scripts/serve.mjs --port 5198)
// and files fetched by formats.mjs. `node incoming.mjs`. The sites themselves are never contacted.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'

const url = process.argv[2] ?? process.env.BUILT_URL ?? 'http://localhost:5198/'
const out = new URL('.', import.meta.url).pathname
const FILES = ['guitarpro7-serenade.gp', 'guitarpro4-fade-to-black.gp4'].map((name) => `${out}formats/${name}`)
const browser = await chromium.launch({
  executablePath: '/usr/bin/brave-browser',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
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
// What is asked before adding, and the answer given.
const asked = []
let answer = true
page.on('dialog', (d) => {
  if (d.type() === 'confirm') asked.push(d.message())
  return answer ? d.accept() : d.dismiss()
})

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
check('the keyboard is back on the button', await page.evaluate(() => document.activeElement?.textContent?.trim() === 'Find online'))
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

// Without the service worker a share says it failed, rather than showing the server's error page.
const early = await browser.newContext()
const first = await early.newPage()
await first.goto(`${url}share`)
await first.waitForSelector('.error', { timeout: 15000 }).catch(() => {})
check('a share before the app has stored itself says so', /could not be received/.test((await first.textContent('.error').catch(() => '')) ?? ''))
await early.close()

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
check('a shared file is added and opened, once asked about in a browser tab', opened && asked.length === 1 && asked[0].includes('Één riff #1.gp4'), asked.join(' | '))
check('the address is tidy again, and nothing is left waiting', new URL(page.url()).search === '' && (await kept()) === 0, page.url())
await page.click('text=Library')
await page.waitForSelector('.songs .song-row')
check('both songs are in the library', (await page.$$('.song-row')).length === 2)
const rows = (count) => page.waitForFunction((n) => document.querySelectorAll('.song-row').length === n, count, { timeout: 15000 }).then(() => true, () => false)
await share([...FILES, `${out}formats/guitarpro7-drum-tabs.gp`])
const three = await rows(3)
await page.waitForTimeout(800)
check('of several files shared only the new one is added', three && (await rows(3)) && (await page.$('.error')) === null && (await kept()) === 0)

// Refused, they are gone for good.
answer = false
await share([`${out}formats/guitarpro3-effects.gp3`])
await page.waitForSelector('.songs .song-row')
await page.waitForTimeout(800)
check('refused, nothing is added or kept', (await rows(3)) && (await kept()) === 0)
answer = true

// Storage fails: kept, and added the next time.
await page.addInitScript(() => {
  if (!sessionStorage.getItem('fail')) return
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...args) {
    if (this.name === 'files') throw new DOMException('Full', 'QuotaExceededError')
    return put.apply(this, args)
  }
})
await page.evaluate(() => sessionStorage.setItem('fail', '1'))
await share([`${out}formats/guitarpro3-effects.gp3`])
await page.waitForSelector('.error', { timeout: 8000 }).catch(() => {})
check('a file that could not be stored is kept', /could not be saved/.test((await page.textContent('.error').catch(() => '')) ?? '') && (await kept()) === 1)
await page.evaluate(() => sessionStorage.setItem('fail', ''))
await page.reload()
const later = await page.waitForSelector('.tracks .track', { timeout: 30000 }).then(() => true, () => false)
await page.waitForTimeout(500)
check('and added when the app is next opened', later && (await kept()) === 0)

// Another website posting a file: asked about, not just added.
const html = `<form action="${url}share" method="post" enctype="multipart/form-data"><input type="file" name="files"></form>`
const other = http.createServer((_, response) => response.writeHead(200, { 'Content-Type': 'text/html' }).end(html)).listen(0)
await page.goto(`http://localhost:${other.address().port}/`)
await page.setInputFiles('input', `${out}formats/guitarpro8-directions.gp`)
asked.length = 0
answer = false
await Promise.all([page.waitForURL((to) => to.href.startsWith(url)), page.evaluate(() => document.querySelector('form').submit())])
await page.waitForSelector('.songs .song-row')
await page.waitForTimeout(800)
check('what another website sends is asked about', asked.length === 1 && (await rows(4)) && (await kept()) === 0, asked.join(' | '))
answer = true
other.close()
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
// In the middle of a take: the take is dropped, not scored against the new song.
await page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await page.click('button[title="Practice"]')
await page.waitForFunction(() => document.querySelector('.play[aria-label^="Start"]:not(:disabled)'), null, { timeout: 15000 })
await page.click('.play')
await page.waitForSelector('.play[aria-label^="Stop"]', { timeout: 10000 })
await page.waitForTimeout(1500)
const was = await page.textContent('.song-title')
await page.evaluate((bytes) => window.__launch({ files: [{ getFile: async () => new File([new Uint8Array(bytes)], 'other.gp4') }] }), [...fs.readFileSync(FILES[1])])
await page.waitForFunction((title) => document.querySelector('.song-title')?.textContent !== title, was, { timeout: 15000 }).catch(() => {})
await page.waitForTimeout(2500)
check('a file opened during a take drops the take', (await page.textContent('.song-title')) !== was && (await page.$('.practice')) === null)
await page.evaluate(() => window.__launch({ files: [{ getFile: async () => { throw new Error('gone') } }] }))
await page.waitForSelector('.error', { timeout: 5000 }).catch(() => {})
check('one that cannot be read is said so', /could not be opened/.test((await page.textContent('.error').catch(() => '')) ?? ''))
await page.evaluate(() => window.__launch({ files: [] }))

const cdp = await context.newCDPSession(page)
const manifest = await cdp.send('Page.getAppManifest')
check('the browser accepts the manifest (it does not report on the file handlers)',manifest.errors.length === 0, manifest.errors.map((e) => e.message).join('; '))
check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
