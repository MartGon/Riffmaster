/** A file to put in an archive. */
export interface ZipEntry {
  name: string
  data: ArrayBuffer | Uint8Array
}

/** Thrown when an archive cannot be written, or is not a ZIP archive or is damaged. */
export class ZipError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZipError'
  }
}

/** A file inside an archive, read on demand. */
export interface ZipFile {
  name: string
  size: number
  read(): Promise<ArrayBuffer>
}

const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_CENTRAL_DIRECTORY = 0x06054b50
const LOCAL_HEADER_SIZE = 30
const CENTRAL_HEADER_SIZE = 46
const END_SIZE = 22
/** The end record plus the longest comment it may carry. */
const MAX_END_SEARCH = END_SIZE + 0xffff
const UTF8_FLAG = 0x0800
const VERSION = 20
const MAX_ENTRIES = 0xffff
const MAX_SIZE = 0xffffffff

let crcTable: Uint32Array | undefined

function table(): Uint32Array {
  if (crcTable) return crcTable
  crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
  }
  return crcTable
}

/** CRC-32 of the bytes; pass the CRC of the bytes before them to continue over chunks. */
export function crc32(data: Uint8Array, previous = 0): number {
  const t = table()
  let c = (previous ^ 0xffffffff) >>> 0
  for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function bytesOf(data: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  return (data instanceof Uint8Array ? data : new Uint8Array(data)) as Uint8Array<ArrayBuffer>
}

/** The MS-DOS time and date fields for a moment, in local time, clamped to the years DOS can hold. */
function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107)
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

/** Builds a ZIP archive with every entry stored uncompressed (method 0), as a Blob of type 'application/zip'. */
export function writeZip(entries: ZipEntry[], modified: Date = new Date()): Blob {
  if (entries.length > MAX_ENTRIES) throw new ZipError(`Too many files for a ZIP archive (${entries.length})`)
  const { time, date } = dosDateTime(modified)
  const encoder = new TextEncoder()
  const seen = new Set<string>()
  const parts: BlobPart[] = []
  const central: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  let centralSize = 0

  for (const entry of entries) {
    if (seen.has(entry.name)) throw new ZipError(`Duplicate file name in archive: ${entry.name}`)
    seen.add(entry.name)
    const name = encoder.encode(entry.name)
    if (name.length > 0xffff) throw new ZipError(`File name too long: ${entry.name}`)
    const data = bytesOf(entry.data)
    const crc = crc32(data)
    if (offset + LOCAL_HEADER_SIZE + name.length + data.length > MAX_SIZE) throw new ZipError('Archive too large (over 4 GB)')

    const local = new Uint8Array(LOCAL_HEADER_SIZE + name.length)
    const l = new DataView(local.buffer)
    l.setUint32(0, LOCAL_HEADER, true)
    l.setUint16(4, VERSION, true)
    l.setUint16(6, UTF8_FLAG, true)
    l.setUint16(8, 0, true)
    l.setUint16(10, time, true)
    l.setUint16(12, date, true)
    l.setUint32(14, crc, true)
    l.setUint32(18, data.length, true)
    l.setUint32(22, data.length, true)
    l.setUint16(26, name.length, true)
    l.setUint16(28, 0, true)
    local.set(name, LOCAL_HEADER_SIZE)

    const header = new Uint8Array(CENTRAL_HEADER_SIZE + name.length)
    const c = new DataView(header.buffer)
    c.setUint32(0, CENTRAL_HEADER, true)
    c.setUint16(4, VERSION, true)
    c.setUint16(6, VERSION, true)
    c.setUint16(8, UTF8_FLAG, true)
    c.setUint16(10, 0, true)
    c.setUint16(12, time, true)
    c.setUint16(14, date, true)
    c.setUint32(16, crc, true)
    c.setUint32(20, data.length, true)
    c.setUint32(24, data.length, true)
    c.setUint16(28, name.length, true)
    // Extra length, comment length, disk number, attributes: all zero.
    c.setUint32(42, offset, true)
    header.set(name, CENTRAL_HEADER_SIZE)

    parts.push(local, data)
    central.push(header)
    offset += local.length + data.length
    centralSize += header.length
  }

  if (offset + centralSize + END_SIZE > MAX_SIZE) throw new ZipError('Archive too large (over 4 GB)')
  const end = new Uint8Array(END_SIZE)
  const e = new DataView(end.buffer)
  e.setUint32(0, END_OF_CENTRAL_DIRECTORY, true)
  e.setUint16(8, entries.length, true)
  e.setUint16(10, entries.length, true)
  e.setUint32(12, centralSize, true)
  e.setUint32(16, offset, true)
  parts.push(...central, end)
  return new Blob(parts, { type: 'application/zip' })
}

/** Finds the end-of-central-directory record in the archive's tail, scanning backwards. */
function findEnd(tail: DataView): number {
  for (let i = tail.byteLength - END_SIZE; i >= 0; i--) {
    if (tail.getUint32(i, true) !== END_OF_CENTRAL_DIRECTORY) continue
    if (i + END_SIZE + tail.getUint16(i + 20, true) <= tail.byteLength) return i
  }
  return -1
}

/** Reads a stretch of a blob, failing as damaged when it runs past the end. */
async function sliceBytes(blob: Blob, start: number, length: number, what: string): Promise<ArrayBuffer> {
  if (start + length > blob.size) throw new ZipError(`${what} is damaged`)
  return blob.slice(start, start + length).arrayBuffer()
}

/** Inflates raw deflate data. */
async function inflate(blob: Blob): Promise<ArrayBuffer> {
  return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()
}

/** Lists the files of a ZIP archive (directories left out) by its central directory. Throws ZipError if it is not a ZIP archive or is damaged. */
export async function readZip(blob: Blob): Promise<ZipFile[]> {
  const tailStart = Math.max(0, blob.size - MAX_END_SEARCH)
  const tail = new DataView(await blob.slice(tailStart).arrayBuffer())
  const at = findEnd(tail)
  if (at < 0) throw new ZipError('Not a ZIP archive')

  const count = tail.getUint16(at + 10, true)
  const centralSize = tail.getUint32(at + 12, true)
  const centralOffset = tail.getUint32(at + 16, true)
  if (count === 0xffff || centralSize === MAX_SIZE || centralOffset === MAX_SIZE) {
    throw new ZipError('ZIP64 archives are not supported')
  }
  if (centralOffset + centralSize > tailStart + at) throw new ZipError('The archive is damaged')

  const dir = new DataView(await blob.slice(centralOffset, centralOffset + centralSize).arrayBuffer())
  const decoder = new TextDecoder()
  const files: ZipFile[] = []
  let p = 0
  for (let i = 0; i < count; i++) {
    if (p + CENTRAL_HEADER_SIZE > dir.byteLength || dir.getUint32(p, true) !== CENTRAL_HEADER) {
      throw new ZipError('The archive is damaged')
    }
    const flags = dir.getUint16(p + 8, true)
    const method = dir.getUint16(p + 10, true)
    const crc = dir.getUint32(p + 16, true)
    const compressedSize = dir.getUint32(p + 20, true)
    const size = dir.getUint32(p + 24, true)
    const nameLength = dir.getUint16(p + 28, true)
    const extraLength = dir.getUint16(p + 30, true)
    const commentLength = dir.getUint16(p + 32, true)
    const offset = dir.getUint32(p + 42, true)
    const next = p + CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLength
    if (next > dir.byteLength) throw new ZipError('The archive is damaged')
    const name = decoder.decode(new Uint8Array(dir.buffer, p + CENTRAL_HEADER_SIZE, nameLength))
    p = next
    if (name.endsWith('/')) continue

    const read = async (): Promise<ArrayBuffer> => {
      if (flags & 1) throw new ZipError(`${name} is encrypted`)
      if (method !== 0 && method !== 8) throw new ZipError(`${name} uses an unsupported compression method (${method})`)
      if (compressedSize === MAX_SIZE || size === MAX_SIZE || offset === MAX_SIZE) {
        throw new ZipError(`${name} needs ZIP64, which is not supported`)
      }
      const local = new DataView(await sliceBytes(blob, offset, LOCAL_HEADER_SIZE, name))
      if (local.getUint32(0, true) !== LOCAL_HEADER) throw new ZipError(`${name} is damaged`)
      const start = offset + LOCAL_HEADER_SIZE + local.getUint16(26, true) + local.getUint16(28, true)
      if (start + compressedSize > blob.size) throw new ZipError(`${name} is damaged`)
      const raw = blob.slice(start, start + compressedSize)
      let data: ArrayBuffer
      if (method === 0) {
        data = await raw.arrayBuffer()
      } else {
        try {
          data = await inflate(raw)
        } catch {
          throw new ZipError(`${name} is damaged`)
        }
      }
      if (data.byteLength !== size || crc32(new Uint8Array(data)) !== crc) throw new ZipError(`${name} is damaged`)
      return data
    }
    files.push({ name, size, read })
  }
  return files
}
