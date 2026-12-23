// Draws the app's icon into public/: a guitar pick on its side, which is also
// a play button, and the string it has just plucked. Run after changing it:
// `node scripts/icons.mjs` (sharp comes with Next.js).
import fs from 'node:fs'
import sharp from 'sharp'

const PICK = 'M392 256C392 282 352 318 296 352C248 381 196 398 168 384C136 368 126 312 126 256C126 200 136 144 168 128C196 114 248 131 296 160C352 194 392 230 392 256Z'
const GROUND = '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8590c"/><stop offset="1" stop-color="#a8330a"/></linearGradient>'

const svg = (corner, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>${GROUND}<clipPath id="c"><rect width="512" height="512" rx="${corner}"/></clipPath></defs><g clip-path="url(#c)"><rect width="512" height="512" fill="url(#g)"/>${body}</g></svg>\n`

const full = `<path d="M0 116H512M0 396H512" stroke="#fff" stroke-opacity=".4" stroke-width="14"/><g transform="translate(-34)"><path d="M0 256H384C404 256 408 200 428 200S454 312 474 312S494 256 514 256H560" fill="none" stroke="#ffd8bd" stroke-width="16" stroke-linejoin="round"/><path d="${PICK}" fill="#fff7ef"/></g>`
// In a browser tab there is room for the pick and a string only.
const small = `<path d="M0 256H512" stroke="#ffd8bd" stroke-width="32"/><path transform="translate(256 256) scale(1.35) translate(-250 -256)" d="${PICK}" fill="#fff7ef"/>`

const png = (name, size, corner) => sharp(Buffer.from(svg(corner, full)), { density: 144 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/${name}`)

fs.writeFileSync('public/favicon.svg', svg(112, small))
await png('icon-192.png', 192, 112)
await png('icon-512.png', 512, 112)
// Android and iOS cut the corners themselves, so these fill the square.
await png('icon-maskable-512.png', 512, 0)
await png('apple-touch-icon.png', 180, 0)
