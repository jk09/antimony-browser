// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { Login } from '../ipc'
import { KeyButton } from './KeyButton'
import { PasswordsView } from './PasswordsView'
import { SaveBar } from './SaveBar'

afterEach(cleanup)

const logins: Login[] = [
  { id: 'l1', name: 'example.com', username: 'ann', url: 'https://example.com' },
  { id: 'b1', name: 'Bank', username: 'bob', url: 'https://bank.test' },
]
async function openView(options: Parameters<typeof fakeApi>[0], request = {}) {
  const fake = fakeApi(options)
  render(<PasswordsView />)
  await act(async () => fake.emit.passwordsOpen(request))
  return fake
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('PasswordsView', () => {
  it('lists and filters logins, and shows a password only while asked', async () => {
    const { api } = await openView({ logins })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ann' } })
    expect(screen.queryByText('Bank')).toBeNull()
    expect(document.body.textContent).not.toContain('hunter2')
    await act(async () => fireEvent.click(button('Show password of example.com ann')))
    expect(api.passwords.reveal).toHaveBeenCalledWith('l1')
    expect(screen.getByText('hunter2')).toBeTruthy()
    fireEvent.click(button('Close passwords'))
    expect(document.body.textContent).toBe('')
  })

  it('adds a login for the page’s site, and edits one without showing its password', async () => {
    const { api } = await openView({ logins }, { url: 'https://new.test' })
    expect(screen.getByLabelText<HTMLInputElement>('Website').value).toBe('https://new.test')
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'cat' } })
    await act(async () => fireEvent.click(button('Generate password')))
    await act(async () => fireEvent.submit(screen.getByRole('form', { name: 'New login' })))
    expect(api.passwords.save).toHaveBeenCalledWith({
      url: 'https://new.test',
      username: 'cat',
      password: 'Generated-1',
    })
    fireEvent.click(button('Edit Bank bob'))
    expect(screen.getByLabelText<HTMLInputElement>('Password').value).toBe('')
    expect(api.passwords.reveal).not.toHaveBeenCalled()
  })

  it('deletes a login after a second click', async () => {
    const { api } = await openView({ logins })
    fireEvent.click(button('Delete example.com ann'))
    expect(api.passwords.delete).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(button('Really delete example.com ann')))
    expect(api.passwords.delete).toHaveBeenCalledWith('l1')
  })

  it('offers no saving where nothing can keep a login', async () => {
    await openView({
      passwordsStatus: { available: false, reason: 'No keyring.' },
    })
    expect(document.body.textContent).toContain('No keyring.')
    expect(button('Add login')).toHaveProperty('disabled', true)
  })
})

it('the save bar passes the choice on and goes away with the offer', async () => {
  const { api, emit } = fakeApi()
  render(<SaveBar />)
  act(() => emit.passwordsOffer({ id: 3, host: 'example.com', username: 'ann', update: true }))
  expect(screen.getByRole('status').textContent).toBe('Update the login for example.com (ann)?')
  await act(async () => fireEvent.click(button('Update')))
  expect(api.passwords.answerOffer).toHaveBeenCalledWith(3, 'save')
  act(() => emit.passwordsOffer(null))
  expect(screen.queryByRole('status')).toBeNull()
})

it('the key shows on pages passwords can be used on and opens the menu', async () => {
  const { api, emit } = fakeApi()
  render(<KeyButton />)
  const state = { title: '', loading: false, canGoBack: false, canGoForward: false }
  act(() => emit.navigation({ ...state, url: 'http://example.com/' }))
  expect(screen.queryByRole('button')).toBeNull()
  act(() => emit.navigation({ ...state, url: 'https://example.com/' }))
  fireEvent.click(button('Passwords for this page'))
  expect(api.passwords.menu).toHaveBeenCalled()
})
