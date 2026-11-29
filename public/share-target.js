// Part of the service worker (see scripts/build-sw.mjs): takes in tab files
// shared to the installed app. They are kept in a cache of their own until
// the page, opened with ?shared=<batch>, has added them to the library
// (src/lib/incoming.ts, which the names here must match).
const SHARED_CACHE = 'shared-files'
const MAX_FILES = 20
const MAX_BYTES = 20 * 1024 * 1024

async function keepShared(request) {
  const kept = []
  try {
    const form = await request.formData()
    const files = form.getAll('files').filter((item) => item instanceof File && item.size > 0)
    if (files.length === 0 || files.length > MAX_FILES || files.some((file) => file.size > MAX_BYTES)) return 'failed'
    const cache = await caches.open(SHARED_CACHE)
    const batch = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`
    for (const [index, file] of files.entries()) {
      const path = `/shared-files/${batch}/${index}`
      kept.push(path)
      const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }
      await cache.put(path, new Response(file, { headers }))
    }
    return batch
  } catch {
    // All of them or none, so what the page says is so.
    const cache = await caches.open(SHARED_CACHE).catch(() => null)
    for (const path of kept) await cache?.delete(path).catch(() => {})
    return 'failed'
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share') return
  event.respondWith(keepShared(event.request).then((batch) => Response.redirect(`/?shared=${batch}`, 303)))
})
