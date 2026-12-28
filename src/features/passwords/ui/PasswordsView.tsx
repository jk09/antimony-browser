import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { closedPage, followSystemPage } from '../../../shared/system-page'
import {
  MAX_FIELD,
  MAX_URL,
  type Login,
  type LoginInput,
  type LoginRef,
  type LoginSource,
  type PasswordsStatus,
} from '../ipc'

const sourceNames: Record<LoginSource, string> = {
  local: 'This computer',
  bitwarden: 'Bitwarden',
}
const keyOf = (ref: LoginRef) => `${ref.source}:${ref.id}`

/** A login being added (no id) or changed. */
function LoginForm({
  initial,
  sources,
  onSave,
  onCancel,
}: {
  initial: LoginInput
  sources: LoginSource[]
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
      {adding && sources.length > 1 && (
        <label>
          Save in
          <select
            value={login.source}
            onChange={(event) => change({ source: event.target.value as LoginSource })}
          >
            {sources.map((source) => (
              <option key={source} value={source}>
                {sourceNames[source]}
              </option>
            ))}
          </select>
        </label>
      )}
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

function Unlock({ status, onDone }: { status: PasswordsStatus; onDone: () => void }) {
  const api = window.antimony.passwords
  const field = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { state, email } = status.bitwarden

  if (state === 'unlocked') {
    return (
      <p className="passwords-notice">
        Bitwarden is unlocked{email && ` for ${email}`}. It locks after 15 minutes without use.{' '}
        <button type="button" onClick={() => void api.lock().then(onDone)}>
          Lock now
        </button>
      </p>
    )
  }
  if (state !== 'locked') {
    return (
      <p className="passwords-notice">
        {state === 'missing' ? (
          <>
            To use Bitwarden, install its command-line tool (
            <code>npm install -g @bitwarden/cli</code> or <code>choco install bitwarden-cli</code>),
            then run <code>bw login</code> in a terminal.{' '}
          </>
        ) : (
          <>
            Bitwarden is installed but not logged in. Run <code>bw login</code> in a terminal.{' '}
          </>
        )}
        <button type="button" onClick={onDone}>
          Check again
        </button>
      </p>
    )
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const input = field.current
    if (!input || busy) return
    const master = input.value
    // Not kept in React state, and gone from the page whatever the answer is.
    input.value = ''
    setBusy(true)
    setError(null)
    api
      .unlock(master)
      .then((result) => {
        if (!result.ok) setError(result.error)
        onDone()
      })
      .catch(() => setError('Bitwarden could not be unlocked.'))
      .finally(() => setBusy(false))
  }
  return (
    <form className="passwords-unlock" aria-label="Unlock Bitwarden" onSubmit={submit}>
      <label>
        Bitwarden master password{email && ` for ${email}`}
        <input ref={field} type="password" autoComplete="off" maxLength={MAX_FIELD} required />
      </label>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Unlocking…' : 'Unlock'}
      </button>
      {error && (
        <p className="passwords-notice error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/**
 * The Passwords page over the page area (the page view is hidden meanwhile): unlock Bitwarden and
 * search, reveal, copy, add, change and delete logins. Opened by /passwords, the key menu and the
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
  const [revealed, setRevealed] = useState<{ key: string; password: string } | null>(null)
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
        setForm(url ? { source: 'local', url, username: '', password: '' } : null)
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

  const sources: LoginSource[] = [
    ...(status?.bitwarden.state === 'unlocked' ? (['bitwarden'] as const) : []),
    ...(status?.local.available ? (['local'] as const) : []),
  ]
  const wanted = filter.trim().toLowerCase()
  const shown = logins.filter((login) =>
    [login.name, login.username, login.url].some((part) => part.toLowerCase().includes(wanted)),
  )
  // The form was opened before the sources were known, or for a source that is gone.
  const formSource = (login: LoginInput): LoginInput =>
    login.id !== undefined || sources.includes(login.source) || !sources[0]
      ? login
      : { ...login, source: sources[0] }

  const save = async (login: LoginInput) => {
    const result = await api.save(login)
    if (!result.ok) return result.error
    setForm(null)
    setNotice({ kind: 'info', text: 'Saved.' })
    return null
  }
  const reveal = async (login: Login) => {
    if (revealed?.key === keyOf(login)) return setRevealed(null)
    setNotice(null)
    const result = await api.reveal({ source: login.source, id: login.id })
    if (result.ok) setRevealed({ key: keyOf(login), password: result.password })
    else setNotice({ kind: 'error', text: result.error })
  }
  const copy = async (login: Login) => {
    const result = await api.copy({ source: login.source, id: login.id })
    setNotice(
      result.ok
        ? { kind: 'info', text: 'Password copied. The clipboard is cleared in 30 seconds.' }
        : { kind: 'error', text: result.error },
    )
  }
  const remove = async (login: Login) => {
    // The first click asks, the second deletes.
    if (deleting !== keyOf(login)) return setDeleting(keyOf(login))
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
      {status ? (
        <Unlock key={status.bitwarden.state} status={status} onDone={refresh} />
      ) : (
        <p className="passwords-notice">Checking Bitwarden…</p>
      )}
      {status && !status.local.available && (
        <p className="passwords-notice">
          Logins can’t be saved on this computer. {status.local.reason}
        </p>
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
          disabled={sources.length === 0}
          onClick={() => setForm({ source: sources[0]!, url: '', username: '', password: '' })}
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
      {form && status && (
        <LoginForm
          key={`${form.source}:${form.id ?? 'new'}:${form.url}`}
          initial={formSource(form)}
          sources={sources}
          onSave={save}
          onCancel={() => setForm(null)}
        />
      )}
      <div className="skills-body">
        {shown.length === 0 ? (
          <p className="passwords-notice">
            {wanted ? 'Nothing matches.' : 'No logins yet. Add one, or unlock Bitwarden.'}
          </p>
        ) : (
          <ul className="skills-list">
            {shown.map((login) => {
              const label = `${login.name} ${login.username}`.trim()
              const visible = revealed?.key === keyOf(login)
              return (
                <li key={keyOf(login)} className="passwords-item">
                  <div className="passwords-who">
                    <strong>{login.name || login.url}</strong>
                    <span>{login.username || 'No username'}</span>
                    {visible && <code>{revealed.password}</code>}
                  </div>
                  <span className="skills-tag">{sourceNames[login.source]}</span>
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
                          source: login.source,
                          id: login.id,
                          url: login.url,
                          username: login.username,
                          password: '',
                        })
                      }
                    >
                      Edit
                    </button>
                    {login.source === 'local' && (
                      <button
                        type="button"
                        className="danger"
                        aria-label={
                          deleting === keyOf(login) ? `Really delete ${label}` : `Delete ${label}`
                        }
                        onClick={() => void remove(login)}
                      >
                        {deleting === keyOf(login) ? 'Really delete?' : 'Delete'}
                      </button>
                    )}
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
