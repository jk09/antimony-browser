import { describe, expect, it } from 'vitest'
import {
  isHeldRepeat,
  overviewKeyFor,
  pageStepFor,
  shortcutLabel,
  stackCommandFor,
  type KeyInput,
} from './keys'

const key = (k: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  type: 'keyDown',
  key: k,
  code: '',
  control: true,
  meta: false,
  alt: false,
  shift: false,
  isAutoRepeat: false,
  ...extra,
})

describe('stack shortcuts', () => {
  it('maps Ctrl+R, +T, +N and +W off macOS and Cmd on macOS', () => {
    expect(stackCommandFor(key('r'), 'linux')).toBe('reload')
    expect(stackCommandFor(key('N'), 'win32')).toBe('new-window')
    // Held, it opens one window.
    expect(isHeldRepeat(key('n', { isAutoRepeat: true }), 'win32')).toBe(true)
    expect(stackCommandFor(key('w'), 'linux')).toBe('close-page')
    expect(stackCommandFor(key('E'), 'linux')).toBe('focus-tree')
    expect(stackCommandFor(key('t'), 'win32')).toBe('new')
    expect(stackCommandFor(key('T', { control: false, meta: true }), 'darwin')).toBe('new')
    expect(stackCommandFor(key('t', { shift: true }), 'linux')).toBeNull()
    expect(stackCommandFor(key('t', { alt: true }), 'linux')).toBeNull()
    expect(stackCommandFor(key('w'), 'darwin')).toBeNull()
    expect(stackCommandFor(key('w', { control: false, meta: true }), 'darwin')).toBe('close-page')
  })

  it('ignores other keys, modifiers, key-ups and repeats', () => {
    expect(stackCommandFor(key('q'), 'linux')).toBeNull()
    expect(stackCommandFor(key('r', { shift: true }), 'linux')).toBeNull()
    expect(stackCommandFor(key('r', { alt: true }), 'linux')).toBeNull()
    expect(stackCommandFor(key('r', { type: 'keyUp' }), 'linux')).toBeNull()
    expect(stackCommandFor(key('w', { isAutoRepeat: true }), 'linux')).toBeNull()
    expect(stackCommandFor(key('r', { control: false }), 'linux')).toBeNull()
  })

  it('closes the branch with Ctrl/Cmd+Alt+W, once however long it is held', () => {
    const w = (extra: Partial<KeyInput> = {}) => key('w', { code: 'KeyW', alt: true, ...extra })
    expect(stackCommandFor(w(), 'win32')).toBe('close-branch')
    expect(stackCommandFor(w({ shift: true }), 'win32')).toBeNull()
    const mac = { key: '∑', control: false, meta: true }
    expect(stackCommandFor(w(mac), 'darwin')).toBe('close-branch')
    expect(stackCommandFor(w({ isAutoRepeat: true }), 'win32')).toBeNull()
    expect(isHeldRepeat(w({ isAutoRepeat: true }), 'win32')).toBe(true)
    expect(shortcutLabel('close-branch', 'win32')).toBe('Ctrl+Alt+W')
    expect(shortcutLabel('close-branch', 'darwin')).toBe('Cmd+Alt+W')
  })

  it('leaves AltGr+W alone where it types a character (Czech and Slovak layouts)', () => {
    const pipe = { code: 'KeyW', alt: true }
    expect(stackCommandFor(key('|', pipe), 'win32')).toBeNull()
    // How Chromium reports it on Windows, for Ctrl+Alt+W too.
    expect(stackCommandFor(key('|', { code: 'KeyW', control: false }), 'win32')).toBeNull()
  })

  it('toggles the panel with Ctrl/Cmd+B, not with Alt, and tells a held key apart', () => {
    expect(stackCommandFor(key('b'), 'linux')).toBe('toggle-panel')
    expect(stackCommandFor(key('b', { control: false, meta: true }), 'darwin')).toBe('toggle-panel')
    expect(stackCommandFor(key('b', { alt: true }), 'win32')).toBeNull()
    expect(stackCommandFor(key('b', { isAutoRepeat: true }), 'linux')).toBeNull()
    expect(isHeldRepeat(key('b', { isAutoRepeat: true }), 'linux')).toBe(true)
    expect(isHeldRepeat(key('b'), 'linux')).toBe(false)
    expect(isHeldRepeat(key('w', { isAutoRepeat: true }), 'linux')).toBe(false)
  })

  it('maps Alt+← and Alt+→ to the pages beside the current one, Cmd+[ and Cmd+] on macOS', () => {
    const alt = (k: string, extra = {}) => key(k, { control: false, alt: true, ...extra })
    expect(pageStepFor(alt('ArrowLeft'), 'win32')).toBe('page-back')
    expect(pageStepFor(alt('ArrowRight', { isAutoRepeat: true }), 'linux')).toBe('page-forward')
    expect(pageStepFor(alt('ArrowLeft', { shift: true }), 'win32')).toBeNull()
    expect(pageStepFor(alt('ArrowLeft', { control: true }), 'win32')).toBeNull()
    expect(pageStepFor(alt('ArrowLeft', { type: 'keyUp' }), 'win32')).toBeNull()
    expect(pageStepFor(key('ArrowLeft', { control: false }), 'win32')).toBeNull()
    // Moves by a word in text there.
    expect(pageStepFor(alt('ArrowLeft'), 'darwin')).toBeNull()
    expect(pageStepFor(key('[', { control: false, meta: true }), 'darwin')).toBe('page-back')
    expect(pageStepFor(key(']', { control: false, meta: true }), 'darwin')).toBe('page-forward')
  })

  it('maps Ctrl/Cmd+Shift+F to the search, and leaves Ctrl+F to find in page', () => {
    expect(stackCommandFor(key('F', { shift: true }), 'win32')).toBe('search')
    expect(stackCommandFor(key('f', { control: false, meta: true, shift: true }), 'darwin')).toBe(
      'search',
    )
    expect(stackCommandFor(key('f'), 'win32')).toBeNull()
    expect(shortcutLabel('search', 'win32')).toBe('Ctrl+Shift+F')
  })

  it('labels the shortcuts per platform', () => {
    expect(shortcutLabel('reload', 'linux')).toBe('Ctrl+R')
    expect(shortcutLabel('new', 'darwin')).toBe('Cmd+T')
    expect(shortcutLabel('close-page', 'win32')).toBe('Ctrl+W')
    expect(shortcutLabel('focus-tree', 'darwin')).toBe('Cmd+E')
  })

  it('maps Ctrl+Tab and Ctrl+Shift+Tab to the overview', () => {
    expect(overviewKeyFor(key('Tab'))).toBe('next')
    expect(overviewKeyFor(key('Tab', { isAutoRepeat: true }))).toBe('next')
    expect(overviewKeyFor(key('Tab', { shift: true }))).toBe('previous')
    expect(overviewKeyFor(key('Tab', { control: false }))).toBeNull()
    expect(overviewKeyFor(key('Tab', { meta: true }))).toBeNull()
    expect(overviewKeyFor(key('Tab', { type: 'keyUp' }))).toBeNull()
    expect(overviewKeyFor(key('Control', { type: 'keyUp', control: false }))).toBeNull()
    expect(overviewKeyFor(key('r'))).toBeNull()
  })
})
