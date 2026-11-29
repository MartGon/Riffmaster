import { describe, expect, it } from 'vitest'
import { siteLink, TAB_SITES } from './tabSites'

describe('tab sites', () => {
  it('searches for what was typed, spaces tidied and signs kept', () => {
    for (const site of TAB_SITES) {
      const link = new URL(siteLink(site, '  AC/DC   Rock & Roll #1? '))
      expect([...link.searchParams.values()], site.name).toContain('AC/DC Rock & Roll #1?')
      expect(link.hash, site.name).toBe('')
      expect(link.origin, site.name).toBe(new URL(site.home).origin)
    }
  })

  it('opens the front page when nothing was typed', () => {
    for (const site of TAB_SITES) expect(siteLink(site, '   ')).toBe(site.home)
  })
})
