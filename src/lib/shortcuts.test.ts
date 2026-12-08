import { describe, expect, it } from 'vitest'
import { shortcutFor, withKeys } from './shortcuts'

const key = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('shortcutFor', () => {
  it('moves by bar with the arrows, and by section with Shift', () => {
    expect(shortcutFor(key('ArrowLeft', 'ArrowLeft'))).toBe('previousBar')
    expect(shortcutFor(key('ArrowRight', 'ArrowRight'))).toBe('nextBar')
    expect(shortcutFor(key('ArrowLeft', 'ArrowLeft', { shiftKey: true }))).toBe('previousSection')
    expect(shortcutFor(key('ArrowRight', 'ArrowRight', { shiftKey: true }))).toBe('nextSection')
  })

  it('goes by the character typed, so letters follow the layout', () => {
    // M on a French keyboard is where ; is on an American one.
    expect(shortcutFor(key('m', 'Semicolon'))).toBe('metronome')
    expect(shortcutFor(key('L', 'KeyL', { shiftKey: true }))).toBe('loop')
    expect(shortcutFor(key('c', 'KeyC'))).toBe('countIn')
  })

  it('takes − and + however they are typed', () => {
    expect(shortcutFor(key('-', 'Minus'))).toBe('slower')
    expect(shortcutFor(key('-', 'NumpadSubtract'))).toBe('slower')
    expect(shortcutFor(key('=', 'Equal'))).toBe('faster')
    expect(shortcutFor(key('+', 'Equal', { shiftKey: true }))).toBe('faster')
    expect(shortcutFor(key('+', 'NumpadAdd'))).toBe('faster')
    expect(shortcutFor(key('0', 'Digit0'))).toBe('writtenTempo')
  })

  it('goes back to the start with Home or R', () => {
    expect(shortcutFor(key('Home', 'Home'))).toBe('restart')
    expect(shortcutFor(key('r', 'KeyR'))).toBe('restart')
  })

  it('leaves keys with Ctrl, Alt or Cmd to the browser', () => {
    expect(shortcutFor(key('r', 'KeyR', { ctrlKey: true }))).toBeNull()
    expect(shortcutFor(key('-', 'Minus', { metaKey: true }))).toBeNull()
    expect(shortcutFor(key('ArrowLeft', 'ArrowLeft', { altKey: true }))).toBeNull()
  })

  it('opens the list with ?', () => {
    expect(shortcutFor(key('?', 'Slash', { shiftKey: true }))).toBe('help')
  })

  it('ignores other keys', () => {
    expect(shortcutFor(key('x', 'KeyX'))).toBeNull()
    expect(shortcutFor(key(' ', 'Space'))).toBeNull()
    expect(shortcutFor(key('ArrowUp', 'ArrowUp'))).toBeNull()
  })
})

describe('withKeys', () => {
  it('names the keys that do the same, leaving out those not set', () => {
    expect(withKeys('Play', ['Space'])).toBe('Play (Space)')
    expect(withKeys('Play', ['Space', 'Page Down'])).toBe('Play (Space or Page Down)')
    expect(withKeys('Back to the start', ['Home', 'R', 'Page Up'])).toBe('Back to the start (Home, R or Page Up)')
    expect(withKeys('Back to the start', ['Home', 'R', null])).toBe('Back to the start (Home or R)')
    expect(withKeys('Chords', [null, undefined, ''])).toBe('Chords')
  })
})
