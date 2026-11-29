/** A place to look for tabs. The app only opens its search; the file is downloaded there, by hand. */
export interface TabSite {
  name: string
  /** What to know before downloading from it. */
  hint: string
  home: string
  search: (query: string) => string
}

export const TAB_SITES: TabSite[] = [
  {
    name: 'Ultimate Guitar',
    hint: 'Choose a Guitar Pro tab. Official tabs cannot be downloaded.',
    home: 'https://www.ultimate-guitar.com/',
    search: (query) => `https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(query)}`,
  },
  {
    name: 'Songsterr',
    hint: 'Downloading Guitar Pro files needs Songsterr Plus.',
    home: 'https://www.songsterr.com/',
    search: (query) => `https://www.songsterr.com/?pattern=${encodeURIComponent(query)}`,
  },
  {
    name: 'ClassClef',
    hint: 'Mostly classical guitar. Choose GPX, where there is one.',
    home: 'https://www.classclef.com/',
    search: (query) => `https://www.classclef.com/?s=${encodeURIComponent(query)}`,
  },
]

/** Where to look on a site: its search for what was typed, or its front page when nothing was. */
export function siteLink(site: TabSite, typed: string): string {
  const query = typed.trim().replace(/\s+/g, ' ')
  return query ? site.search(query) : site.home
}
