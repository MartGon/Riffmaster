// Takes the guitar out of a recording: `npm run separate -- <file> [<file>…]`.
// Writes "<name> (no guitar).mp3" beside each file; add it in RiffMaster with
// "Add a version without guitar…", under Sound and tuning, to the song that
// has the full recording. Options, before or after the files:
//   --out <file>    where to write, for a single input file
//   --format <ext>  mp3 (the default), m4a, flac, wav or ogg
//   --guitar        also write "<name> (guitar).<ext>": the guitar on its own
//   --best          two passes averaged: a little cleaner, twice as slow
//   --cpu           use the processor even when there is a graphics card
// Needs `npm run separate:setup` once.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = new URL('..', import.meta.url).pathname
const python = `${root}.demucs/bin/python`
if (!fs.existsSync(python)) {
  console.error('Run `npm run separate:setup` once first.')
  process.exit(1)
}

const args = process.argv.slice(2)
const files = []
let out = null
let format = 'mp3'
let guitar = false
let best = false
let cpu = false
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i]
  else if (args[i] === '--format') format = String(args[++i]).replace(/^\./, '')
  else if (args[i] === '--guitar') guitar = true
  else if (args[i] === '--best') best = true
  else if (args[i] === '--cpu') cpu = true
  else files.push(args[i])
}
if (files.length === 0) {
  console.error('Usage: npm run separate -- "path/to/song.mp3" [--format mp3|m4a|flac|wav|ogg] [--guitar] [--best]')
  process.exit(1)
}
if (out && files.length > 1) {
  console.error('--out is for one file at a time.')
  process.exit(1)
}

let failed = 0
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`${file}: no such file`)
    failed++
    continue
  }
  const parsed = path.parse(path.resolve(file))
  const target = out ?? path.join(parsed.dir, `${parsed.name} (no guitar).${format}`)
  const extra = guitar ? ['--guitar', path.join(path.dirname(target), `${parsed.name} (guitar).${path.extname(target).slice(1) || format}`)] : []
  const started = Date.now()
  const result = spawnSync(python, [`${root}scripts/separate.py`, file, target, ...extra, '--shifts', best ? '2' : '1', ...(cpu ? ['--cpu'] : [])], { stdio: 'inherit' })
  if (result.status !== 0) {
    failed++
    continue
  }
  console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s: ${target}`)
}
process.exit(failed > 0 ? 1 : 0)
