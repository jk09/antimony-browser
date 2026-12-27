import { useEffect, useState } from 'react'
import type { OfferAnswer, SaveOffer } from '../ipc'

const labels = { local: 'on this computer', bitwarden: 'in Bitwarden' }

/** Asks whether to keep a login just submitted in a page; at the top of the assistant panel. */
export function SaveBar() {
  const api = window.antimony.passwords
  const [offer, setOffer] = useState<SaveOffer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(
    () =>
      api.onOfferChanged((next) => {
        setOffer(next)
        setError(null)
        setBusy(false)
      }),
    [api],
  )

  if (!offer) return null
  const answer = (choice: OfferAnswer) => {
    setBusy(true)
    api
      .answerOffer(offer.id, choice)
      .then((result) => {
        if (!result.ok) setError(result.error)
      })
      .catch(() => setError('The login could not be saved.'))
      .finally(() => setBusy(false))
  }
  const update = offer.places.some((place) => place.update)
  return (
    <section className="save-bar" aria-label="Save login">
      <p role="status">
        {update ? 'Update' : 'Save'} the login for <strong>{offer.host}</strong>
        {offer.username && ` (${offer.username})`}?
      </p>
      {error && (
        <p className="passwords-notice error" role="alert">
          {error}
        </p>
      )}
      <div className="passwords-actions">
        {offer.places.map((place) => (
          <button
            key={place.source}
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => answer(place.source)}
          >
            {place.update ? 'Update' : 'Save'} {labels[place.source]}
          </button>
        ))}
        <button type="button" disabled={busy} onClick={() => answer('dismiss')}>
          Not now
        </button>
        <button type="button" disabled={busy} onClick={() => answer('never')}>
          Never for this site
        </button>
      </div>
    </section>
  )
}
