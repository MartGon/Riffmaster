// Runs the browser checks one after the other, with servers of its own:
// `npm run e2e` for all of them, or `npm run e2e -- player wait` for some.
// A check that fails is run once more, because those that listen to live audio
// can fail while the computer is busy; both results are reported.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = fileURLToPath(new URL('..', import.meta.url))
const logs = `${here}logs/`
/** These need the built app, the others the dev server. */
const BUILT = ['library', 'incoming', 'worklet-scope', 'worklet-retry']
/** Only when asked for by name: it sends a wrong password to your Supabase project. */
const ASKED_FOR = ['sync']
const TIME_LIMIT = 15 * 60_000

const all = fs
  .readdirSync(here)
  .filter((file) => /^[a-z].*\.mjs$/.test(file))
  .map((file) => file.slice(0, -4))
  .filter((name) => name !== 'run' && name !== 'expected')
const asked = process.argv.slice(2).map((name) => name.replace(/^e2e\//, '').replace(/\.mjs$/, ''))
const unknown = asked.filter((name) => !all.includes(name))
if (unknown.length > 0) {
  console.error(`There is no check called ${unknown.join(', ')}. There are: ${all.join(', ')}`)
  process.exit(2)
}
const source = (name) => fs.readFileSync(`${here}${name}.mjs`, 'utf8')
const missing = (name) => {
  const text = source(name)
  if (/californication\.gp/.test(text) && !fs.existsSync(`${root}samples/californication.gp`)) return 'needs samples/californication.gp'
  // formats.mjs fetches them, and has had its turn by then.
  if (name !== 'formats' && /formats\//.test(text) && !fs.existsSync(`${here}formats`)) return 'needs the files fetched by formats.mjs'
  return null
}
const chosen = all.filter((name) => (asked.length > 0 ? asked.includes(name) : !ASKED_FOR.includes(name)))
// formats.mjs first, as others use the files it fetches.
chosen.sort((a, b) => Number(b === 'formats') - Number(a === 'formats'))

fs.mkdirSync(logs, { recursive: true })
/** Ends a process and all it has started. */
const end = (child, signal = 'SIGTERM') => {
  try {
    process.kill(-child.pid, signal)
  } catch {
    // It has ended already.
  }
}
/** The same for one that may not heed it: Playwright only closes its browser. */
const endForGood = (child) => {
  end(child)
  const timer = setTimeout(() => end(child, 'SIGKILL'), 5000)
  void child.ended.then(() => clearTimeout(timer))
}
const children = new Set()
const start = (command, args, log, env = {}) => {
  const out = fs.openSync(log, 'w')
  const child = spawn(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', out, out], detached: true })
  fs.closeSync(out)
  children.add(child)
  child.ended = new Promise((resolve) => {
    child.on('error', () => resolve(-1))
    child.on('exit', (code) => resolve(code ?? -1))
  }).finally(() => children.delete(child))
  return child
}
const stop = async (child) => {
  endForGood(child)
  await Promise.race([child.ended, new Promise((resolve) => setTimeout(resolve, 10_000))])
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    for (const child of children) end(child)
    process.exit(130)
  })
}
process.on('exit', () => {
  for (const child of children) end(child)
})

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
/** Waits until a server of ours answers; null if it ends or takes too long. */
const serve = async (command, args, log) => {
  const port = await freePort()
  const child = start(command, args(port), log, { NEXT_TELEMETRY_DISABLED: '1' })
  let ended = false
  void child.ended.then(() => (ended = true))
  const url = `http://localhost:${port}/`
  for (const giveUp = Date.now() + 120_000; Date.now() < giveUp && !ended; ) {
    const answered = await fetch(url).then((response) => response.ok, () => false)
    if (answered && !ended) return { child, url }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  await stop(child)
  return null
}
const node = process.execPath
const run = async (name, args, env) => {
  const log = `${logs}${name}.log`
  const child = start(node, [`${here}${name}.mjs`, ...args], log, env)
  let late = false
  const timer = setTimeout(() => {
    late = true
    endForGood(child)
  }, TIME_LIMIT)
  const code = await child.ended
  clearTimeout(timer)
  end(child) // A browser left behind by a check that broke off.
  const text = fs.readFileSync(log, 'utf8')
  const failures = text.split('\n').filter((line) => line.startsWith('FAIL'))
  const passes = text.split('\n').filter((line) => line.startsWith('PASS')).length
  // Breaking off counts as failing, however well it went until then.
  if (late) failures.push(`took more than ${TIME_LIMIT / 60_000} minutes`)
  else if (code !== 0 && failures.length === 0) {
    const lines = text.split('\n').filter((line) => !line.startsWith('PASS'))
    const why = lines.find((line) => /^(\w+\.)*\w*Error\b/.test(line)) ?? lines.find((line) => /error/i.test(line))
    failures.push(`broke off: ${why?.trim() ?? `exit code ${code}`}`)
  } else if (passes === 0 && name !== 'expected') failures.push('checked nothing')
  return { ok: code === 0 && failures.length === 0, passes, failures, log }
}

const summary = []
const runAll = async (names, env) => {
  for (const name of names) {
    const lacking = missing(name)
    if (lacking) {
      console.log(`skip  ${name}: ${lacking}`)
      summary.push({ name, result: 'skipped' })
      continue
    }
    let result = await run(name, [], env)
    const first = result
    if (!result.ok) {
      console.log(`      ${name} failed (load ${os.loadavg()[0].toFixed(1)}), once more:\n${first.failures.map((line) => `        ${line.slice(0, 300)}`).join('\n')}`)
      fs.copyFileSync(result.log, `${logs}${name}-first.log`)
      result = await run(name, [], env)
    }
    console.log(`${result.ok ? 'ok  ' : 'FAIL'}  ${name}: ${result.passes} passed${result.ok && !first.ok ? ', on the second try' : ''}`)
    if (!result.ok) console.log(`${result.failures.map((line) => `        ${line.slice(0, 300)}`).join('\n')}\n        ${result.log}`)
    summary.push({ name, result: !result.ok ? 'failed' : first.ok ? 'passed' : 'second' })
  }
}
const cannotRun = (names, why) => {
  console.log(`FAIL  ${why}; not run: ${names.join(', ')}`)
  for (const name of names) summary.push({ name, result: 'failed' })
}

const dev = chosen.filter((name) => !BUILT.includes(name))
const built = chosen.filter((name) => BUILT.includes(name))
if (dev.length > 0) {
  const copied = (await start(node, ['scripts/copy-assets.mjs'], `${logs}assets.log`).ended) === 0
  const server = copied && (await serve(node, (port) => ['node_modules/next/dist/bin/next', 'dev', '--webpack', '-p', String(port)], `${logs}dev-server.log`))
  if (!server) {
    cannotRun(dev, `The dev server did not start (is another one running in this folder? see assets.log and dev-server.log in ${logs})`)
  } else {
    const env = { APP_URL: server.url }
    // What the sample tab expects, which the practice checks compare with.
    if (dev.some((name) => /expected\.json/.test(source(name))) && !missing('expected')) {
      const expected = await run('expected', [], env)
      if (!expected.ok) console.log(`      expected.mjs failed, so the practice checks may compare with old notes: ${expected.failures[0]} (${expected.log})`)
    }
    await runAll(dev, env)
    await stop(server.child)
  }
}
if (built.length > 0) {
  const npm = start('npm', ['run', 'build'], `${logs}build.log`)
  const server = (await npm.ended) === 0 && (await serve(node, (port) => ['scripts/serve.mjs', '--port', String(port)], `${logs}built-server.log`))
  if (!server) {
    cannotRun(built, `The app was not built or served (see ${logs}build.log)`)
  } else {
    await runAll(built, { BUILT_URL: server.url })
    await stop(server.child)
  }
}

const names = (result) => summary.filter((one) => one.result === result).map((one) => one.name)
console.log(`\n${names('passed').length + names('second').length} of ${summary.length} passed`)
if (names('second').length > 0) console.log(`Only on the second try: ${names('second').join(', ')}`)
if (names('skipped').length > 0) console.log(`Skipped: ${names('skipped').join(', ')}`)
if (names('failed').length > 0) console.log(`Failed: ${names('failed').join(', ')}`)
process.exit(names('failed').length > 0 ? 1 : 0)
