import { renameSync } from 'node:fs'

interface Damaged {
  file: string
  aside: string
}
let damaged: Damaged[] = []

/** Remembers that `file` couldn't be read and was moved to `aside`, to tell the user. */
export function noteDamaged(file: string, aside: string): void {
  damaged.push({ file, aside })
}

/** What was damaged since the last call. */
export function takeDamaged(): Damaged[] {
  const taken = damaged
  damaged = []
  return taken
}

/** Opens a database; a file that can't be opened is moved aside so it starts afresh. */
export function openOrSetAside<T>(file: string, open: (file: string) => T): T {
  try {
    return open(file)
  } catch (error) {
    const aside = `${file}.corrupt-${Date.now()}`
    console.warn(`${file} can't be opened, moved to ${aside}`, error)
    let moved = false
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        renameSync(`${file}${suffix}`, `${aside}${suffix}`)
        moved ||= suffix === ''
      } catch {
        // Missing -wal / -shm files are fine.
      }
    }
    const opened = open(file)
    if (moved) noteDamaged(file, aside)
    return opened
  }
}
