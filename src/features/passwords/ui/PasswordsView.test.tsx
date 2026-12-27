// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import type { Login, PasswordsStatus } from '../ipc'
import { KeyButton } from './KeyButton'
import { PasswordsView } from './PasswordsView'
import { SaveBar } from './SaveBar'

afterEach(cleanup)

const logins: Login[] = [
  { source: 'local', id: 'l1', name: 'example.com', username: 'ann', url: 'https://example.com' },
  { source: 'bitwarden', id: 'b1', name: 'Bank', username: 'bob', url: 'https://bank.test' },
]
const status = (state: PasswordsStatus['bitwarden']['state']): PasswordsStatus => ({
  local: { available: true, reason: '' },
  bitwarden: { state, email: 'me@example.com' },
})
async function openView(options: Parameters<typeof fakeApi>[0], request = {}) {
  const fake = fakeApi(options)
  render(<PasswordsView />)
  await act(async () => fake.emit.passwordsOpen(request))
  return fake
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('PasswordsView', () => {
  it('lists and filters logins, and shows a password only while asked', async () => {
    const { api } = await openView({ logins, passwordsStatus: status('unlocked') })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ann' } })
    expect(screen.queryByText('Bank')).toBeNull()
    expect(document.body.textContent).not.toContain('hunter2')
    await act(async () => fireEvent.click(button('Show password of example.com ann')))
    expect(api.passwords.reveal).toHaveBeenCalledWith({ source: 'local', id: 'l1' })
    expect(screen.getByText('hunter2')).toBeTruthy()
    fireEvent.click(button('Close passwords'))
    expect(document.body.textContent).toBe('')
  })

  it('unlocks Bitwarden and empties the field at once', async () => {
    const { api } = await openView({ passwordsStatus: status('locked') })
    const field = screen.getByLabelText<HTMLInputElement>(/master password/)
    expect(field.type).toBe('password')
    fireEvent.change(field, { target: { value: 'master' } })
    api.passwords.unlock.mockResolvedValueOnce({ ok: false, error: 'Not accepted.' })
    fireEvent.submit(screen.getByRole('form', { name: 'Unlock Bitwarden' }))
    expect(field.value).toBe('')
    expect(api.passwords.unlock).toHaveBeenCalledWith('master')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Not accepted.'))
  })

  it('says how to set Bitwarden up', async () => {
    await openView({ passwordsStatus: status('missing') })
    expect(document.body.textContent).toContain('choco install bitwarden-cli')
    cleanup()
    await openView({ passwordsStatus: status('logged-out') })
    expect(document.body.textContent).toContain('bw login')
  })

  it('adds a login for the page’s site, and edits one without showing its password', async () => {
    const { api } = await openView(
      { logins, passwordsStatus: status('unlocked') },
      { url: 'https://new.test' },
    )
    expect(screen.getByLabelText<HTMLInputElement>('Website').value).toBe('https://new.test')
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'cat' } })
    await act(async () => fireEvent.click(button('Generate password')))
    await act(async () => fireEvent.submit(screen.getByRole('form', { name: 'New login' })))
    expect(api.passwords.save).toHaveBeenCalledWith({
      source: 'local',
      url: 'https://new.test',
      username: 'cat',
      password: 'Generated-1',
    })
    fireEvent.click(button('Edit Bank bob'))
    expect(screen.getByLabelText<HTMLInputElement>('Password').value).toBe('')
    expect(api.passwords.reveal).not.toHaveBeenCalled()
  })

  it('deletes only logins on this computer, after a second click', async () => {
    const { api } = await openView({ logins, passwordsStatus: status('unlocked') })
    expect(screen.queryByRole('button', { name: 'Delete Bank bob' })).toBeNull()
    fireEvent.click(button('Delete example.com ann'))
    expect(api.passwords.delete).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(button('Really delete example.com ann')))
    expect(api.passwords.delete).toHaveBeenCalledWith('l1')
  })

  it('offers no saving where nothing can keep a login', async () => {
    await openView({
      passwordsStatus: {
        local: { available: false, reason: 'No keyring.' },
        bitwarden: { state: 'locked', email: '' },
      },
    })
    expect(document.body.textContent).toContain('No keyring.')
    expect(button('Add login')).toHaveProperty('disabled', true)
  })
})

it('the save bar passes the choice on and goes away with the offer', async () => {
  const { api, emit } = fakeApi()
  render(<SaveBar />)
  const places = [{ source: 'local', update: true } as const]
  act(() => emit.passwordsOffer({ id: 3, host: 'example.com', username: 'ann', places }))
  expect(screen.getByRole('status').textContent).toBe('Update the login for example.com (ann)?')
  await act(async () => fireEvent.click(button('Update on this computer')))
  expect(api.passwords.answerOffer).toHaveBeenCalledWith(3, 'local')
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
