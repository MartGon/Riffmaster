import { describe, expect, it } from 'vitest'
import { crc32, readZip, writeZip, ZipError } from './zip'

const encoder = new TextEncoder()

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  for (let i = 0; i < length; i += 65536) crypto.getRandomValues(bytes.subarray(i, Math.min(i + 65536, length)))
  return bytes
}

async function deflateRaw(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** A one-file archive with its data deflated (method 8), headers written by hand. */
function deflatedZip(name: string, original: Uint8Array, compressed: Uint8Array, method = 8): Blob {
  const nameBytes = encoder.encode(name)
  const local = new DataView(new ArrayBuffer(30))
  local.setUint32(0, 0x04034b50, true)
  local.setUint16(4, 20, true)
  local.setUint16(6, 0x0800, true)
  local.setUint16(8, method, true)
  local.setUint32(14, crc32(original), true)
  local.setUint32(18, compressed.length, true)
  local.setUint32(22, original.length, true)
  local.setUint16(26, nameBytes.length, true)

  const central = new DataView(new ArrayBuffer(46))
  central.setUint32(0, 0x02014b50, true)
  central.setUint16(4, 20, true)
  central.setUint16(6, 20, true)
  central.setUint16(8, 0x0800, true)
  central.setUint16(10, method, true)
  central.setUint32(16, crc32(original), true)
  central.setUint32(20, compressed.length, true)
  central.setUint32(24, original.length, true)
  central.setUint16(28, nameBytes.length, true)
  central.setUint32(42, 0, true)

  const centralOffset = 30 + nameBytes.length + compressed.length
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, 1, true)
  end.setUint16(10, 1, true)
  end.setUint32(12, 46 + nameBytes.length, true)
  end.setUint32(16, centralOffset, true)
  return new Blob([local, nameBytes, compressed as Uint8Array<ArrayBuffer>, central, nameBytes, end])
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926)
  })

  it('continues over chunks', () => {
    const bytes = encoder.encode('123456789')
    expect(crc32(bytes.subarray(4), crc32(bytes.subarray(0, 4)))).toBe(0xcbf43926)
  })

  it('is zero for no bytes', () => {
    expect(crc32(new Uint8Array(0))).toBe(0)
  })
})

describe('writeZip and readZip', () => {
  it('round-trips several files, including an empty one, a UTF-8 name and 1 MB of binary', async () => {
    const big = randomBytes(1024 * 1024)
    const entries = [
      { name: 'song.json', data: encoder.encode('{"title":"Kickstart"}') },
      { name: 'empty.txt', data: new Uint8Array(0) },
      { name: 'tabs/Mötley Crüe – Kickstart.gp', data: encoder.encode('GP data').buffer },
      { name: 'audio/take.webm', data: big },
    ]
    const blob = writeZip(entries, new Date(2024, 5, 15, 13, 45, 30))
    expect(blob.type).toBe('application/zip')

    const files = await readZip(blob)
    expect(files.map(f => f.name)).toEqual(entries.map(e => e.name))
    expect(files.map(f => f.size)).toEqual([21, 0, 7, big.length])
    for (const [i, file] of files.entries()) {
      const data = entries[i].data
      const expected = data instanceof Uint8Array ? data : new Uint8Array(data)
      expect(new Uint8Array(await file.read())).toEqual(expected)
    }
  })

  it('sets the UTF-8 flag and the DOS date and time', async () => {
    const blob = writeZip([{ name: 'a', data: new Uint8Array([1]) }], new Date(2024, 5, 15, 13, 45, 30))
    const view = new DataView(await blob.arrayBuffer())
    expect(view.getUint16(6, true)).toBe(0x0800)
    expect(view.getUint16(10, true)).toBe((13 << 11) | (45 << 5) | 15)
    expect(view.getUint16(12, true)).toBe((44 << 9) | (6 << 5) | 15)
  })

  it('writes an empty archive that reads back as no files', async () => {
    const blob = writeZip([])
    expect(blob.size).toBe(22)
    expect(await readZip(blob)).toEqual([])
  })

  it('rejects duplicate names', () => {
    const data = new Uint8Array([1])
    expect(() => writeZip([{ name: 'a.txt', data }, { name: 'a.txt', data }])).toThrow(ZipError)
  })

  it('rejects more than 65535 files', () => {
    const data = new Uint8Array(0)
    const entries = Array.from({ length: 65536 }, (_, i) => ({ name: `f${i}`, data }))
    expect(() => writeZip(entries)).toThrow(ZipError)
  })
})

describe('readZip', () => {
  it('reads deflated files', async () => {
    const original = encoder.encode('Kickstart my heart, give it a start. '.repeat(500))
    const compressed = await deflateRaw(original)
    expect(compressed.length).toBeLessThan(original.length)
    const files = await readZip(deflatedZip('lyrics.txt', original, compressed))
    expect(files).toHaveLength(1)
    expect(files[0].name).toBe('lyrics.txt')
    expect(files[0].size).toBe(original.length)
    expect(new Uint8Array(await files[0].read())).toEqual(original)
  })

  it('lists but will not read a file with an unsupported method', async () => {
    const original = encoder.encode('hello')
    const files = await readZip(deflatedZip('x.bin', original, original, 14))
    expect(files.map(f => f.name)).toEqual(['x.bin'])
    await expect(files[0].read()).rejects.toThrow(ZipError)
  })

  it('leaves out directories', async () => {
    const blob = writeZip([
      { name: 'tabs/', data: new Uint8Array(0) },
      { name: 'tabs/a.gp', data: new Uint8Array([1, 2]) },
    ])
    expect((await readZip(blob)).map(f => f.name)).toEqual(['tabs/a.gp'])
  })

  it('finds the end record behind an archive comment', async () => {
    const zip = new Uint8Array(await writeZip([{ name: 'a', data: new Uint8Array([7]) }]).arrayBuffer())
    const comment = encoder.encode('made by Rocksterr')
    new DataView(zip.buffer).setUint16(zip.length - 2, comment.length, true)
    const files = await readZip(new Blob([zip, comment]))
    expect(new Uint8Array(await files[0].read())).toEqual(new Uint8Array([7]))
  })

  it('throws ZipError when a stored file is corrupted', async () => {
    const name = 'take.webm'
    const zip = new Uint8Array(await writeZip([{ name, data: randomBytes(1000) }]).arrayBuffer())
    zip[30 + name.length + 500] ^= 0xff
    const files = await readZip(new Blob([zip]))
    await expect(files[0].read()).rejects.toThrow(ZipError)
    await expect(files[0].read()).rejects.toThrow('take.webm is damaged')
  })

  it('throws ZipError when deflated data is corrupted', async () => {
    const original = encoder.encode('abcdefghij'.repeat(1000))
    const compressed = await deflateRaw(original)
    compressed[Math.floor(compressed.length / 2)] ^= 0xff
    const files = await readZip(deflatedZip('a.txt', original, compressed))
    await expect(files[0].read()).rejects.toThrow(ZipError)
  })

  it('throws ZipError for something that is not a ZIP archive', async () => {
    await expect(readZip(new Blob(['just some text, not an archive']))).rejects.toThrow(ZipError)
    await expect(readZip(new Blob([]))).rejects.toThrow(ZipError)
    await expect(readZip(new Blob([randomBytes(100_000) as Uint8Array<ArrayBuffer>]))).rejects.toThrow(ZipError)
  })

  it('throws ZipError for a truncated archive', async () => {
    const zip = await writeZip([{ name: 'a', data: randomBytes(1000) }]).arrayBuffer()
    await expect(readZip(new Blob([zip.slice(500)]))).rejects.toThrow(ZipError)
  })
})
