// Part of the service worker (see scripts/build-sw.mjs): takes in tab files
// shared to the installed app. They are kept in a cache of their own until
// the page, opened with ?shared=<batch>, adds them to the library
// (src/lib/incoming.ts, which the names here must match).
const SHARED_CACHE = 'shared-files'
const DAY_MS = 24 * 60 * 60 * 1000

async function keepShared(request) {
  try {
    const form = await request.formData()
    const files = form.getAll('files').filter((item) => item instanceof File && item.size > 0)
    if (files.length === 0) return 'failed'
    const cache = await caches.open(SHARED_CACHE)
    // Files whose page never came for them.
    for (const old of await cache.keys()) {
      const at = Number(new URL(old.url).pathname.split('/')[2]?.split('-')[0])
      if (!(Date.now() - at < DAY_MS)) await cache.delete(old)
    }
    const batch = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`
    for (const [index, file] of files.entries()) {
      const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }
      await cache.put(`/shared-files/${batch}/${index}`, new Response(file, { headers }))
    }
    return batch
  } catch {
    return 'failed'
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share') return
  event.respondWith(keepShared(event.request).then((batch) => Response.redirect(`/?shared=${batch}`, 303)))
})
