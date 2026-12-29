import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { closedPage, followSystemPage } from '../../../shared/system-page'
import { MAX_FIELD, MAX_URL, type Login, type LoginInput, type PasswordsStatus } from '../ipc'

/** A login being added (no id) or changed. */
function LoginForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: LoginInput
  /** Resolves with an error to show, or null once saved. */
  onSave: (login: LoginInput) => Promise<string | null>
  onCancel: () => void
}) {
  const [login, setLogin] = useState(initial)
  const [visible, setVisible] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = (part: Partial<LoginInput>) => setLogin((current) => ({ ...current, ...part }))
  const adding = initial.id === undefined

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    void onSave(login).then((problem) => {
      setSaving(false)
      setError(problem)
    })
  }
  const generate = () => {
    void window.antimony.passwords.generate().then((password) => {
      change({ password })
      setVisible(true)
    })
  }

  return (
    <form
      className="passwords-form"
      aria-label={adding ? 'New login' : 'Edit login'}
      onSubmit={submit}
    >
      <label>
        Website
        <input
          type="text"
          autoFocus={!initial.url}
          required
          spellCheck={false}
          maxLength={MAX_URL}
          placeholder="example.com"
          value={login.url}
          onChange={(event) => change({ url: event.target.value })}
        />
      </label>
      <label>
        Username
        <input
          type="text"
          autoFocus={initial.url !== ''}
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_FIELD}
          value={login.username}
          onChange={(event) => change({ username: event.target.value })}
        />
      </label>
      <label>
        Password
        <input
          type={visible ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          required={adding}
          maxLength={MAX_FIELD}
          placeholder={adding ? '' : 'Unchanged'}
          value={login.password}
          onChange={(event) => change({ password: event.target.value })}
        />
      </label>
      {error && (
        <p className="passwords-notice error" role="alert">
          {error}
        </p>
      )}
      <div className="passwords-actions">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={generate}>
          Generate password
        </button>
        <button type="button" onClick={() => setVisible((shown) => !shown)}>
          {visible ? 'Hide password' : 'Show password'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/**
 * The Passwords page over the page area (the page view is hidden meanwhile): search, reveal, copy, add, change and delete logins. Opened by /passwords, the Fill Login menu and the
 * File menu, closed with × or Escape. Leaving or closing it drops every revealed password.
 */
export function PasswordsView() {
  const { passwords: api, stacks } = window.antimony
  const [page, setPage] = useState(closedPage)
  const { open } = page
  const [status, setStatus] = useState<PasswordsStatus | null>(null)
  const [logins, setLogins] = useState<Login[]>([])
  const [filter, setFilter] = useState('')
  const [form, setForm] = useState<LoginInput | null>(null)
  const [revealed, setRevealed] = useState<{ id: string; password: string } | null>(null)
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const search = useRef<HTMLInputElement>(null)

  const refresh = useCallback(() => {
    const log = (reason: unknown) => console.error(reason)
    api.list().then(setLogins).catch(log)
    api.status().then(setStatus).catch(log)
  }, [api])

  useEffect(
    () =>
      api.onOpen(({ url }) => {
        stacks.openSystemPage('passwords').catch((reason: unknown) => console.error(reason))
        setNotice(null)
        setForm(url ? { url, username: '', password: '' } : null)
        refresh()
      }),
    [api, stacks, refresh],
  )
  useEffect(
    () =>
      followSystemPage(
        stacks,
        'passwords',
        (state) => {
          setPage(state)
          // A revealed password doesn't wait behind another page.
          if (!state.shown) setRevealed(null)
        },
        () => {
          setFilter('')
          setForm(null)
          setDeleting(null)
        },
      ),
    [stacks],
  )
  useEffect(() => (open ? api.onListChanged(refresh) : undefined), [api, open, refresh])
  useEffect(() => {
    if (page.shown) search.current?.focus()
  }, [page.shown, page.asked])

  if (!open) return null

  const close = () => {
    stacks.closeSystemPage('passwords').catch((reason: unknown) => console.error(reason))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (form) setForm(null)
    else close()
  }

  const wanted = filter.trim().toLowerCase()
  const shown = logins.filter((login) =>
    [login.name, login.username, login.url].some((part) => part.toLowerCase().includes(wanted)),
  )
  const save = async (login: LoginInput) => {
    const result = await api.save(login)
    if (!result.ok) return result.error
    setForm(null)
    setNotice({ kind: 'info', text: 'Saved.' })
    return null
  }
  const reveal = async (login: Login) => {
    if (revealed?.id === login.id) return setRevealed(null)
    setNotice(null)
    const result = await api.reveal(login.id)
    if (result.ok) setRevealed({ id: login.id, password: result.password })
    else setNotice({ kind: 'error', text: result.error })
  }
  const copy = async (login: Login) => {
    const result = await api.copy(login.id)
    setNotice(
      result.ok
        ? { kind: 'info', text: 'Password copied. The clipboard is cleared in 30 seconds.' }
        : { kind: 'error', text: result.error },
    )
  }
  const remove = async (login: Login) => {
    // The first click asks, the second deletes.
    if (deleting !== login.id) return setDeleting(login.id)
    setDeleting(null)
    const result = await api.delete(login.id)
    if (!result.ok) setNotice({ kind: 'error', text: result.error })
  }

  return (
    <section
      className="system-page passwords-view"
      hidden={!page.shown}
      aria-label="Passwords"
      onKeyDown={onKeyDown}
    >
      <header className="skills-header">
        <h2>Passwords</h2>
        <button
          type="button"
          className="assistant-hide"
          aria-label="Close passwords"
          title="Close passwords (Esc)"
          onClick={close}
        >
          ×
        </button>
      </header>
      {status && !status.available && (
        <p className="passwords-notice">Logins can’t be saved on this computer. {status.reason}</p>
      )}
      <div className="passwords-toolbar">
        <input
          ref={search}
          type="search"
          className="skills-filter"
          aria-label="Search logins"
          placeholder="Search by site or username"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <button
          type="button"
          disabled={!status?.available}
          onClick={() => setForm({ url: '', username: '', password: '' })}
        >
          Add login
        </button>
      </div>
      {notice && (
        <p
          className={`passwords-notice ${notice.kind}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      )}
      {form && (
        <LoginForm
          key={`${form.id ?? 'new'}:${form.url}`}
          initial={form}
          onSave={save}
          onCancel={() => setForm(null)}
        />
      )}
      <div className="skills-body">
        {shown.length === 0 ? (
          <p className="passwords-notice">
            {wanted
              ? 'Nothing matches.'
              : 'No logins yet. Sign in to a site and save its login, or add one here.'}
          </p>
        ) : (
          <ul className="skills-list">
            {shown.map((login) => {
              const label = `${login.name} ${login.username}`.trim()
              const visible = revealed?.id === login.id
              return (
                <li key={login.id} className="passwords-item">
                  <div className="passwords-who">
                    <strong>{login.name || login.url}</strong>
                    <span>{login.username || 'No username'}</span>
                    {visible && <code>{revealed.password}</code>}
                  </div>
                  <div className="passwords-actions">
                    <button
                      type="button"
                      aria-label={`${visible ? 'Hide' : 'Show'} password of ${label}`}
                      onClick={() => void reveal(login)}
                    >
                      {visible ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Copy password of ${label}`}
                      onClick={() => void copy(login)}
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${label}`}
                      onClick={() =>
                        setForm({
                          id: login.id,
                          url: login.url,
                          username: login.username,
                          password: '',
                        })
                      }
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="danger"
                      aria-label={
                        deleting === login.id ? `Really delete ${label}` : `Delete ${label}`
                      }
                      onClick={() => void remove(login)}
                    >
                      {deleting === login.id ? 'Really delete?' : 'Delete'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
