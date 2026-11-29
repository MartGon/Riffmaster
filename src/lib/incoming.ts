/**
 * Files that reach the app from outside the page: opened with the installed
 * app on a computer, or shared to it on a phone. The manifest asks for both,
 * and public/share-target.js receives what is shared.
 */

const SHARED_CACHE = 'shared-files'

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

/** The files of a batch, in the order they were shared, which are then no longer kept for it. Throws when there are none. */
export async function takeSharedFiles(batch: string): Promise<File[]> {
  const cache = await caches.open(SHARED_CACHE)
  const at = (request: Request) => Number(new URL(request.url).pathname.split('/')[3])
  const kept = (await cache.keys())
    .filter((request) => new URL(request.url).pathname.split('/')[2] === batch)
    .sort((a, b) => at(a) - at(b))
  const files: File[] = []
  for (const request of kept) {
    const response = await cache.match(request)
    if (response) files.push(new File([await response.blob()], decodeURIComponent(response.headers.get('X-File-Name') ?? 'Shared tab')))
  }
  if (files.length === 0) throw new Error('Nothing was shared')
  for (const request of kept) await cache.delete(request)
  return files
}
