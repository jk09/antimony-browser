import { useEffect, useState } from 'react'
import type { StackPages } from '../../stacks/ipc'
import type { AnswerRef } from '../shared/answer'

export interface AnswerLinks {
  /** The assistant is still using the browser: links wait until it is done. */
  busy: boolean
  /** What a click does, or null when the stack or page isn't open. */
  describe(ref: AnswerRef): string | null
  open(ref: AnswerRef): void
}

type Place = { stack: StackPages; nodeId?: number; title: string }

/** Where a reference is open now; for a web address the page that has it, last used stack first. */
function find(stacks: StackPages[], ref: AnswerRef): Place | null {
  for (const stack of stacks) {
    if (ref.kind !== 'url' && stack.name !== ref.stack) continue
    if (ref.kind === 'stack') return { stack, title: stack.rootTitle }
    const row = stack.rows.find((page) =>
      ref.kind === 'page' ? page.ref === ref.ref : page.url === ref.url,
    )
    if (row) return { stack, nodeId: row.id, title: row.title || row.url }
  }
  return null
}

/** What the links in answers lead to, kept up to date while `active` (an answer is shown). */
export function useAnswerLinks(active: boolean, busy: boolean): AnswerLinks {
  const api = window.antimony
  const [stacks, setStacks] = useState<StackPages[]>([])
  useEffect(() => {
    if (!active) return
    let live = true
    const load = () => {
      api.stacks
        .pages()
        .then((pages) => live && setStacks(pages))
        .catch((reason: unknown) => console.error(reason))
    }
    load()
    const unsubscribe = api.stacks.onChanged(load)
    return () => {
      live = false
      unsubscribe()
    }
  }, [api, active])

  const go = async (ref: AnswerRef) => {
    // A stack's own window hears only of its own stack: look again before going.
    const now = await api.stacks.pages()
    setStacks(now)
    const place = find(now, ref)
    if (place?.nodeId !== undefined) await api.stacks.openPage(place.stack.id, place.nodeId)
    else if (place) await api.stacks.switch(place.stack.id)
    else if (ref.kind === 'url') await api.navigation.go(ref.url)
  }

  return {
    busy,
    describe(ref) {
      const place = find(stacks, ref)
      if (place) return `Go to “${place.title || place.stack.name}” in @${place.stack.name}`
      return ref.kind === 'url' ? `Open ${ref.url}` : null
    },
    open: (ref) => void go(ref).catch((reason: unknown) => console.error(reason)),
  }
}
