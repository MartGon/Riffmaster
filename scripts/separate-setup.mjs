// Makes the Python environment that takes the guitar out of recordings:
// `npm run separate:setup`, once. It goes in .demucs/ (not kept in git) and
// takes about 1 GB: PyTorch for the processor, and Demucs. The model itself
// (about 80 MB) is downloaded on the first `npm run separate`.
//
// Needs Python 3.10 or later and ffmpeg. PyTorch is the processor-only build:
// the graphics cards it supports today are newer than many, and a song takes
// a few minutes on the processor.
//
// Demucs and Open-Unmix are installed without their own requirements: those
// pin old versions of torchaudio and lameenc, which do not install on new
// Pythons, and are only needed for reading and writing audio, which
// scripts/separate.py leaves to ffmpeg.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'

const root = new URL('..', import.meta.url).pathname
const venv = `${root}.demucs`
const python = `${venv}/bin/python`

const has = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0
if (!has('ffmpeg', ['-version'])) {
  console.error('ffmpeg is needed: install it first (Fedora: sudo dnf install ffmpeg).')
  process.exit(1)
}
const system = ['python3', 'python'].find((command) => has(command, ['--version']))
if (!system) {
  console.error('Python 3.10 or later is needed: install it first.')
  process.exit(1)
}
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })

if (!fs.existsSync(python)) {
  console.log('Making the Python environment in .demucs/ …')
  run(system, ['-m', 'venv', venv])
}
const pip = (...args) => run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', ...args])
pip('--upgrade', 'pip')
console.log('Installing PyTorch (processor only, about 900 MB) …')
pip('torch', '--index-url', 'https://download.pytorch.org/whl/cpu')
pip('numpy', 'einops', 'julius>=0.2.3', 'pyyaml', 'tqdm')
pip('--no-deps', 'demucs==4.1.0', 'openunmix==1.3.0')
run(python, ['-c', 'from demucs.pretrained import get_model; from demucs.apply import apply_model'])
console.log('\nReady. Take the guitar out of a recording with:\n  npm run separate -- "path/to/song.mp3"')
