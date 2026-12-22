// Backing up and restoring the library: a backup downloaded from one browser holds the tab,
// its practice history and a routine, and restoring it in an empty browser brings them back;
// restoring again adds nothing; a backup dropped on the app opens the restore; phone size.
// Needs the dev server (APP_URL, default port 5199); needs no tab file.
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const APP = process.env.APP_URL ?? 'http://localhost:5199/'
const out = new URL('.', import.meta.url).pathname
const results = []
const check = (name, ok, extra = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`)
}
const errors = []
const browser = await chromium.launch({ executablePath: '/usr/bin/brave-browser', headless: true })

async function newPage(viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(APP)
  await page.waitForSelector('.library-empty')
  return { context, page }
}

const text = async (page, selector) => ((await page.textContent(selector)) ?? '').replace(/\s+/g, ' ').trim()

// One browser: an exercise in the library, a take of it and a routine.
const first = await newPage()
check('an empty library offers to restore a backup', (await first.page.$('.library-foot button:has-text("Restore a backup")')) !== null)
await first.page.click('.action-menu button:has-text("Exercises")')
await first.page.click('.action-menu-list button:has-text("Scales and drills")')
await first.page.waitForSelector('dialog[open] select[name=exercise]')
await first.page.selectOption('dialog[open] select[name=exercise]', 'minor-pentatonic')
await first.page.click('dialog[open] button[type=submit]')
await first.page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
await first.page.click('.topbar .button')
await first.page.waitForSelector('.song-open')
await first.page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('riffmaster')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const songs = await new Promise((resolve) => {
    const request = db.transaction('songs').objectStore('songs').getAll()
    request.onsuccess = () => resolve(request.result)
  })
  const songId = songs[0].id
  const now = Date.now()
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['takes', 'routines'], 'readwrite')
    tx.objectStore('takes').put({
      id: 'b1', songId, at: now, trackIndex: 0, speed: 1, startBar: 0, endBar: 1, scored: 8, onTime: 8, early: 0, late: 0, missed: 0,
      accuracy: 1, trainer: false, bars: { 0: { scored: 8, missed: 0, offTime: 0 } }, durationMs: 60_000,
    })
    tx.objectStore('routines').put({
      id: 'routine-b', name: 'Backup routine', description: '', author: 'Test', createdAt: now, updatedAt: now, deletedAt: null,
      steps: [{ id: 's1', kind: 'focus', songId, title: songs[0].title, trackIndex: 0, bars: null, speed: null, minutes: 5, note: '' }],
    })
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
})
await first.page.reload()
await first.page.waitForSelector('.song-open')
const title = await text(first.page, '.song-row-title')
await first.page.click('.library-foot button:has-text("Back up or restore")')
await first.page.waitForSelector('dialog[open].backup-dialog .backup-holds')
const holds = await text(first.page, 'dialog[open] .backup-holds')
check('the dialog says what a backup holds', /^1 tab, 1 practice take and 1 routine · \d+ KB$/.test(holds), holds)
check('no backup made yet', (await text(first.page, 'dialog[open] .backup-when')) === 'No backup made on this device yet.')
await first.page.screenshot({ path: `${out}backup-dialog.png` })
const [download] = await Promise.all([first.page.waitForEvent('download'), first.page.click('dialog[open] button:has-text("Download backup")')])
const folder = mkdtempSync(join(tmpdir(), 'riffmaster-backup-'))
const file = join(folder, download.suggestedFilename())
await download.saveAs(file)
check('the backup is named after today', /^riffmaster-backup-\d{4}-\d\d-\d\d\.zip$/.test(download.suggestedFilename()), download.suggestedFilename())
const listing = execFileSync('unzip', ['-l', file], { encoding: 'utf8' })
check('it is a ZIP with the description and the tab', listing.includes('riffmaster-backup.json') && /tabs\/.+\.gp/.test(listing), listing.split('\n').slice(3, -3).join(' | '))
execFileSync('unzip', ['-tq', file])
check('unzip finds nothing wrong with it', true)
await first.page.waitForFunction(() => document.querySelector('dialog[open] .backup-when')?.textContent?.startsWith('Last backup'))
check('the dialog remembers the backup', (await text(first.page, 'dialog[open] .backup-when')).startsWith('Last backup from this device: '))
await first.context.close()

// Another browser, empty: restore it.
const second = await newPage()
await second.page.click('.library-foot button:has-text("Restore a backup")')
await second.page.waitForSelector('dialog[open].backup-dialog')
check('downloading is off for an empty library', await second.page.$eval('dialog[open] button:has-text("Download backup")', (b) => b.disabled))
await second.page.setInputFiles('dialog[open] input[type=file]', file)
await second.page.waitForSelector('dialog[open] button:has-text("Restore")')
const found = await text(second.page, 'dialog[open] section:nth-of-type(2) .backup-holds')
check('the chosen backup is described before restoring', /^Backup from .+: 1 tab, 1 practice take and 1 routine\.$/.test(found), found)
await second.page.click('dialog[open] button:has-text("Restore")')
await second.page.waitForFunction(() => document.querySelector('dialog[open] section:nth-of-type(2) .backup-holds')?.textContent?.startsWith('Added'))
const report = await text(second.page, 'dialog[open] section:nth-of-type(2) .backup-holds')
check('it reports what was added', report === 'Added 1 tab, 1 practice take and 1 routine.', report)
await second.page.screenshot({ path: `${out}backup-restored.png` })
await second.page.click('dialog[open] button:has-text("Close")')
await second.page.waitForSelector('.song-open')
check('the tab is back in the library', (await text(second.page, '.song-row-title')) === title)
check('with its practice history', (await text(second.page, '.song-row-meta')).includes('1 take'), await text(second.page, '.song-row-meta'))
check('and the routine', (await second.page.textContent('body')).includes('Backup routine'))
await second.page.click('.song-open')
await second.page.waitForFunction(() => !document.querySelector('.play')?.disabled, null, { timeout: 60000 })
check('the restored tab opens', true)
await second.page.click('.topbar .button')
await second.page.waitForSelector('.song-open')

// The same backup again, this time dropped on the app through the file picker.
await second.page.setInputFiles('input[type=file]', file)
await second.page.waitForSelector('dialog[open] button:has-text("Restore")')
check('a backup given as a file to add opens the restore', true)
await second.page.click('dialog[open] button:has-text("Restore")')
await second.page.waitForFunction(() => document.querySelector('dialog[open] section:nth-of-type(2) .backup-holds')?.textContent?.startsWith('Nothing'))
check('restoring again adds nothing', (await text(second.page, 'dialog[open] section:nth-of-type(2) .backup-holds')).startsWith('Nothing was missing'))
await second.page.click('dialog[open] button:has-text("Close")')
check('still one tab', (await second.page.$$('.song-open')).length === 1)

// Something that is not a backup.
await second.page.click('.library-foot button:has-text("Back up or restore")')
await second.page.waitForSelector('dialog[open].backup-dialog')
await second.page.setInputFiles('dialog[open] input[type=file]', { name: 'other.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') })
await second.page.waitForSelector('dialog[open] .dialog-error')
check('another file is turned away', (await text(second.page, 'dialog[open] .dialog-error')) === 'This file is not a RiffMaster backup.')
await second.context.close()

// Phone size.
const phone = await newPage({ width: 375, height: 667 })
await phone.page.click('.library-foot button:has-text("Restore a backup")')
await phone.page.waitForSelector('dialog[open].backup-dialog')
const fits = await phone.page.$eval('dialog[open]', (d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth)
check('the dialog fits a phone', fits)
await phone.page.screenshot({ path: `${out}backup-phone.png` })
await phone.context.close()

check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((ok) => !ok).length
console.log(failed === 0 ? `\nAll ${results.length} checks passed` : `\n${failed} of ${results.length} checks failed`)
process.exit(failed === 0 ? 0 : 1)
