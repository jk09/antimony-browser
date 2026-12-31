// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { NavigationState, PageProblem as Problem } from '../ipc'
import { PageProblem, UnresponsiveBar } from './PageProblem'

afterEach(cleanup)

async function show(problem?: Problem, more: Partial<NavigationState> = {}) {
  const { api, emit } = fakeApi()
  render(
    <>
      <input aria-label="Elsewhere" />
      <PageProblem />
      <UnresponsiveBar />
    </>,
  )
  const update = (next?: Problem, changes: Partial<NavigationState> = {}) =>
    act(async () =>
      emit.navigation({
        url: '',
        title: '',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        zoom: 1,
        covered: false,
        ...changes,
        ...(next && { problem: next }),
      }),
    )
  await update(problem, more)
  return { navigation: api.navigation, update }
}
const load = (code: number, error: string): Problem => ({
  kind: 'load',
  url: 'https://shop.example/cart',
  code,
  error,
})

describe('a page with a problem', () => {
  it.each([
    [-105, 'ERR_NAME_NOT_RESOLVED', 'Can’t find shop.example'],
    [-102, 'ERR_CONNECTION_REFUSED', 'shop.example refused the connection'],
    [-202, 'ERR_CERT_AUTHORITY_INVALID', 'The connection to shop.example isn’t safe'],
    [-106, 'ERR_INTERNET_DISCONNECTED', 'You’re offline'],
    [-2, 'ERR_FAILED', 'Can’t open shop.example'],
  ])('explains %i in plain words', async (code, error, title) => {
    await show(load(code, error))
    expect(screen.getByRole('heading').textContent).toBe(title)
    expect(screen.getByText('https://shop.example/cart')).toBeTruthy()
    expect(screen.getByText(error)).toBeTruthy()
  })

  it('tries again, goes back only where there is a page, and goes when the page is there', async () => {
    const problem = load(-102, 'ERR_CONNECTION_REFUSED')
    const { navigation, update } = await show(problem)
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect(document.activeElement).toBe(retry)
    expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull()
    fireEvent.click(retry)
    expect(navigation.retry).toHaveBeenCalledOnce()
    await update(problem, { loading: true, canGoBack: true })
    fireEvent.click(screen.getByRole('button', { name: 'Trying…' }))
    expect(navigation.retry).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(navigation.back).toHaveBeenCalledOnce()
    await update()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('leaves the keyboard where something is being typed', async () => {
    const { update } = await show()
    screen.getByRole('textbox', { name: 'Elsewhere' }).focus()
    await update({ kind: 'crashed', url: 'https://shop.example/' })
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Elsewhere' }))
  })

  it('offers to wait for or reload a page that doesn’t respond', async () => {
    const { navigation } = await show({ kind: 'unresponsive', url: 'https://shop.example/' })
    expect(screen.queryByRole('heading')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Wait' }))
    expect(navigation.wait).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Reload page' }))
    expect(navigation.retry).toHaveBeenCalledOnce()
  })
})
