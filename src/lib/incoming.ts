/**
 * Files that reach the app from outside the page: opened with the installed
 * app on a computer, or shared to it on a phone. The manifest asks for both,
 * and public/share-target.js receives what is shared.
 */

const SHARED_CACHE = 'shared-files'
/** Shared files that could not be added are tried again for this long. */
const KEEP_MS = 24 * 60 * 60 * 1000

interface LaunchQueue {
  setConsumer(consumer: (params: { files?: readonly FileSystemFileHandle[] }) => void): void
}

/** Hands over files opened with the app, now and later; only some browsers have this. */
export function onFilesOpened(handle: (files: File[]) => void, onError: () => void): void {
  const queue = (window as { launchQueue?: LaunchQueue }).launchQueue
  queue?.setConsumer(({ files }) => {
    if (!files || files.length === 0) return
    Promise.all(files.map((file) => file.getFile())).then(handle, onError)
  })
}

/** The batch of shared files this page was opened for, taken out of its address so a reload does not ask again. */
export function takeSharedBatch(): string | null {
  const url = new URL(window.location.href)
  const batch = url.searchParams.get('shared')
  if (batch === null) return null
  url.searchParams.delete('shared')
  window.history.replaceState(window.history.state, '', url)
  return batch
}

/**
 * Adds what was shared: the batch this page was opened for, and any left
 * from before because the page was closed or storage failed. `add` says
 * whether the files are dealt with; until then they are kept. Any website
 * can send files here from a browser tab, so `confirm` is asked first
 * unless the installed app was opened to receive them.
 */
export async function receiveShared(
  opened: string | null,
  confirm: (names: string[]) => boolean,
  add: (files: File[]) => Promise<boolean>,
): Promise<void> {
  // Neither exists on a page opened without HTTPS, where nothing can be shared either.
  if (!('caches' in window) || !('locks' in navigator) || !(await caches.has(SHARED_CACHE))) return
  // One window at a time, so none adds what another is adding.
  await navigator.locks.request(SHARED_CACHE, async () => {
    const cache = await caches.open(SHARED_CACHE)
    const batches = new Map<string, { index: number; request: Request }[]>()
    for (const request of await cache.keys()) {
      const [, , batch, index] = new URL(request.url).pathname.split('/')
      if (Date.now() - Number(batch.split('-')[0]) < KEEP_MS) {
        batches.set(batch, [...(batches.get(batch) ?? []), { index: Number(index), request }])
      } else await cache.delete(request)
    }
    // What was just shared comes last, so it is what ends up open.
    const order = [...batches].sort(([a], [b]) => Number(a === opened) - Number(b === opened) || a.localeCompare(b))
    for (const [batch, entries] of order) {
      entries.sort((a, b) => a.index - b.index)
      const files: File[] = []
      for (const { request } of entries) {
        const response = await cache.match(request)
        if (response) files.push(new File([await response.blob()], decodeURIComponent(response.headers.get('X-File-Name') ?? '') || 'Shared tab'))
      }
      const trusted = batch === opened && window.matchMedia('(display-mode: standalone)').matches
      const wanted = trusted || confirm(files.map((file) => file.name))
      if (wanted && !(await add(files))) continue
      for (const { request } of entries) await cache.delete(request)
    }
  })
}
