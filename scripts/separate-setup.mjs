// Makes the Python environment that takes the guitar out of recordings:
// `npm run separate:setup`, once. It goes in .demucs/ (not kept in git):
// PyTorch and Demucs. The model itself (about 55 MB) is downloaded on the
// first `npm run separate`.
//
// Needs Python 3.10 or later and ffmpeg. With an NVIDIA graphics card, PyTorch
// is the build for it (about 6 GB with its CUDA libraries), which separates a
// song several times faster; cards older than the GTX 16 series (compute
// capability below 7.5) get the CUDA 12.6 build, the last made for them.
// Without one, or with `--cpu`, it is the processor-only build (about 1 GB).
// Running it again switches between the two when the card changes.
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
const pip = (...args) => run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-cache-dir', ...args])
pip('--upgrade', 'pip')

/** The NVIDIA card's compute capability, such as 6.1; null when there is none. */
function cardCapability() {
  const result = spawnSync('nvidia-smi', ['--query-gpu=compute_cap', '--format=csv,noheader'], { encoding: 'utf8' })
  if (result.status !== 0) return null
  const found = result.stdout.split('\n').map(Number).filter((value) => value > 0)
  return found.length > 0 ? Math.max(...found) : null
}
const capability = process.argv.includes('--cpu') ? null : cardCapability()
// Older cards than these have no kernels in any build that runs on today's Python.
const card = capability !== null && capability >= 5 ? capability : null
const build = card === null ? 'cpu' : card < 7.5 ? 'cu126' : 'cu128'
const installed = spawnSync(python, ['-c', "import torch; print('cpu' if torch.version.cuda is None else 'cuda')"], { encoding: 'utf8' })
const current = installed.status === 0 ? installed.stdout.trim() : null
if (current && current !== (build === 'cpu' ? 'cpu' : 'cuda')) {
  console.log(`Replacing the ${current === 'cpu' ? 'processor-only' : 'graphics card'} build of PyTorch …`)
  run(python, ['-m', 'pip', 'uninstall', '-y', 'torch'])
}
console.log(
  card === null
    ? 'Installing PyTorch for the processor (about 900 MB) …'
    : `Installing PyTorch for the NVIDIA card (compute capability ${card}, ${build}; about 6 GB) …`,
)
pip('torch', '--index-url', `https://download.pytorch.org/whl/${build}`)
pip('numpy', 'einops', 'julius>=0.2.3', 'pyyaml', 'tqdm')
pip('--no-deps', 'demucs==4.1.0', 'openunmix==1.3.0')
run(python, ['-c', 'from demucs.pretrained import get_model; from demucs.apply import apply_model'])
if (card !== null) {
  // The card must really run it: a build without kernels for it says so only when used.
  const check = spawnSync(python, ['-c', "import torch; x = torch.ones(64, 64, device='cuda'); float((x @ x).sum()); print(torch.cuda.get_device_name(0))"], {
    encoding: 'utf8',
  })
  if (check.status === 0) console.log(`The graphics card works: ${check.stdout.trim()}`)
  else console.log(`The graphics card could not be used, so the processor will be:\n${check.stderr.trim().split('\n').at(-1)}`)
}
console.log('\nReady. Take the guitar out of a recording with:\n  npm run separate -- "path/to/song.mp3"')
