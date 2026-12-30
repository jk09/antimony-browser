import type { Passage } from '../shared/page-scripts'

type Texts = { id: number; text: string }[]

/** Translations by language and passage, in memory only; the oldest go first. */
export class TranslationCache {
  private readonly entries = new Map<string, string[]>()

  constructor(private readonly max = 20_000) {}

  private key(language: string, passage: Passage): string {
    return JSON.stringify([language.toLowerCase(), ...passage.map(({ text }) => text)])
  }

  /** Remembers the passages whose texts are all in `texts`. */
  add(language: string, passages: Passage[], texts: Texts): void {
    const byId = new Map(texts.map(({ id, text }) => [id, text]))
    for (const passage of passages) {
      const own = passage.filter((part) => !part.keep).map((part) => byId.get(part.id))
      if (own.every((text) => text !== undefined)) {
        this.entries.set(this.key(language, passage), own)
      }
    }
    for (const key of this.entries.keys()) {
      if (this.entries.size <= this.max) break
      this.entries.delete(key)
    }
  }

  /** The known texts of these passages, and the passages that aren't known. */
  known(language: string, passages: Passage[]): { texts: Texts; unknown: Passage[] } {
    const texts: Texts = []
    const unknown: Passage[] = []
    for (const passage of passages) {
      const own = passage.filter((part) => !part.keep)
      const found =
        this.entries.get(this.key(language, passage)) ??
        // Translated part by part, when the model lost the marks between them.
        own.map((part) =>
          /\p{L}/u.test(part.text) ? this.entries.get(this.key(language, [part]))?.[0] : part.text,
        )
      if (found.some((text) => text === undefined)) unknown.push(passage)
      else own.forEach((part, n) => texts.push({ id: part.id, text: found[n]! }))
    }
    return { texts, unknown }
  }
}
