// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { NavigationState } from '../ipc'
import { AddressBar } from './AddressBar'

const at = (url: string): NavigationState => ({
  url,
  title: 'A page',
  loading: false,
  canGoBack: false,
  canGoForward: false,
})

const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Page address' })
const shown = (url: string) => screen.getByRole('button', { name: `Page address: ${url}` })

describe('AddressBar', () => {
  // jsdom has no execCommand: fire the copy event Chromium would.
  let copied: string | null = null
  beforeEach(() => {
    copied = null
    document.execCommand = () => {
      const setData = (_type: string, text: string) => (copied = text)
      return document.dispatchEvent(
        Object.assign(new Event('copy', { cancelable: true }), { clipboardData: { setData } }),
      )
    }
  })
  afterEach(cleanup)

  function open(url = 'https://a.example/one') {
    const fake = fakeApi()
    render(<AddressBar />)
    act(() => fake.emit.navigation(at(url)))
    fireEvent.click(shown(url))
    return fake
  }

  it('shows the address of a page restored before it mounted, then follows navigations', async () => {
    const { api, emit } = fakeApi()
    api.navigation.state.mockResolvedValue(at('https://a.example/restored'))
    render(<AddressBar />)
    expect(await screen.findByText('https://a.example/restored')).toBeTruthy()
    act(() => emit.navigation(at('https://a.example/next')))
    expect(shown('https://a.example/next')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('turns into a text box with the address selected; Enter loads what was typed', () => {
    const { api } = open()
    expect(document.activeElement).toBe(box())
    expect(box().selectionEnd).toBe('https://a.example/one'.length)
    fireEvent.change(box(), { target: { value: 'b.example/two' } })
    fireEvent.submit(box())
    expect(api.navigation.go).toHaveBeenCalledWith('https://b.example/two')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('keeps text that is not a web address and says so', () => {
    const { api } = open()
    fireEvent.change(box(), { target: { value: 'file:///etc/passwd' } })
    fireEvent.submit(box())
    expect(api.navigation.go).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Not a web address')
    expect(box().value).toBe('file:///etc/passwd')
  })

  it('puts the address back on Escape and when focus leaves the bar', () => {
    open()
    fireEvent.change(box(), { target: { value: 'half typed' } })
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(document.activeElement).toBe(shown('https://a.example/one'))
    fireEvent.click(shown('https://a.example/one'))
    expect(box().value).toBe('https://a.example/one')
    fireEvent.blur(box(), { relatedTarget: screen.getByRole('button', { name: 'Copy address' }) })
    expect(box()).toBeTruthy()
    fireEvent.blur(box(), { relatedTarget: null })
    expect(shown('https://a.example/one')).toBeTruthy()
  })

  it('copies the address in one click without opening the text box', () => {
    const { emit } = fakeApi()
    render(<AddressBar />)
    const copy = screen.getByRole<HTMLButtonElement>('button', { name: 'Copy address' })
    expect(copy.disabled).toBe(true)
    act(() => emit.navigation(at('https://a.example/one')))
    fireEvent.click(copy)
    expect(copied).toBe('https://a.example/one')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('button', { name: 'Address copied' })).toBeTruthy()
  })

  it('copies the text in the box while editing and stays open', () => {
    open()
    fireEvent.change(box(), { target: { value: 'half typed' } })
    const copy = screen.getByRole('button', { name: 'Copy address' })
    // Pressing the icon must not take focus from the box.
    expect(fireEvent.mouseDown(copy)).toBe(false)
    fireEvent.click(copy)
    expect(copied).toBe('half typed')
    expect(document.activeElement).toBe(box())
    expect(box().value).toBe('half typed')
  })

  it('does not say copied when the browser refused to copy', () => {
    open()
    document.execCommand = () => false
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }))
    expect(screen.queryByRole('button', { name: 'Address copied' })).toBeNull()
  })
})
