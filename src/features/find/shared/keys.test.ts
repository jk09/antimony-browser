import { describe, expect, it } from 'vitest'
import { findKeyFor, type KeyInput } from './keys'

const press = (key: string, held: Partial<KeyInput> = {}): KeyInput => ({
  type: 'keyDown',
  key,
  control: false,
  meta: false,
  alt: false,
  shift: false,
  ...held,
})

describe('findKeyFor', () => {
  it('knows the keys to open and to step, with Ctrl or, on macOS, Cmd', () => {
    expect(findKeyFor(press('f', { control: true }), 'win32')).toBe('open')
    expect(findKeyFor(press('f', { meta: true }), 'darwin')).toBe('open')
    expect(findKeyFor(press('F3'), 'win32')).toBe('next')
    expect(findKeyFor(press('F3', { shift: true }), 'win32')).toBe('previous')
    expect(findKeyFor(press('g', { control: true }), 'linux')).toBe('next')
    expect(findKeyFor(press('G', { meta: true, shift: true }), 'darwin')).toBe('previous')
  })

  it('leaves everything else alone', () => {
    expect(findKeyFor(press('f'), 'win32')).toBeNull()
    expect(findKeyFor(press('f', { control: true }), 'darwin')).toBeNull()
    expect(findKeyFor(press('F', { control: true, shift: true }), 'win32')).toBeNull()
    expect(findKeyFor(press('f', { control: true, alt: true }), 'win32')).toBeNull()
    expect(findKeyFor(press('F3', { control: true }), 'win32')).toBeNull()
    expect(findKeyFor({ ...press('F3'), type: 'keyUp' }, 'win32')).toBeNull()
  })
})
