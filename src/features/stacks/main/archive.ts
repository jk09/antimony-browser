// The stack history: every stack and every page that was ever in its tree, open or closed.
// node:sqlite is built into Electron's Node (no native module).
import { DatabaseSync } from 'node:sqlite'
import { translationIn } from '../../../shared/translated-url'
import type { RecordedPage, RecordedStack, Stack, StackNode } from '../ipc'
import { badgeLook, isSiteIcon, isStackColor, isStackIcon } from '../shared/look'
import { propsOf, type RecordedNode } from '../shared/recorded'
import { queryWords, searchPages } from '../shared/search'
import { titlesSummary } from '../shared/summary'
import type { StackSummarySource } from './summarize'

const SCHEMA_VERSION = 2

// `props`: the stack's fields without its nodes, as JSON, so new fields need no migration.
// `page_key`: the page's address as history knows it (canonical), to find its picture and to
// remove it with the page. `forgotten`: deleted from history while open; goes when it's closed.
const schema = `
CREATE TABLE stacks (
  id TEXT PRIMARY KEY,
  props TEXT NOT NULL,
  last_used_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE TABLE pages (
  stack_id TEXT NOT NULL REFERENCES stacks(id) ON DELETE CASCADE,
  node_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  page_key TEXT NOT NULL,
  title TEXT NOT NULL,
  parent_id INTEGER,
  opened_at INTEGER NOT NULL,
  last_visited_at INTEGER NOT NULL,
  closed_at INTEGER,
  forgotten INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (stack_id, node_id)
);
CREATE INDEX pages_key ON pages(page_key);
CREATE INDEX pages_forgotten ON pages(stack_id) WHERE forgotten = 1;
`

// What a model wrote about a stack. `pages`: how many it had then, to tell when to write it again.
const schema2 = `
CREATE TABLE summaries (
  stack_id TEXT PRIMARY KEY REFERENCES stacks(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  pages INTEGER NOT NULL
);
`

type Row = Record<string, unknown>

/** What was last written about a stack: its props and each node's row, to write only changes. */
interface Written {
  props: string
  nodes: Map<number, string>
}

const signature = (node: StackNode) =>
  JSON.stringify([node.url, node.title, node.parentId, node.lastVisitedAt])

export class StackArchive {
  private readonly db: DatabaseSync
  private readonly written = new Map<string, Written>()
  /** Counts deletions of pages, so a summary asked for before one isn't stored after it. */
  private deletions = 0

  /** `keyOf`: the address history knows a URL by. */
  constructor(
    file: string,
    private readonly keyOf: (url: string) => string,
  ) {
    this.db = new DatabaseSync(file)
    try {
      this.db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
        PRAGMA secure_delete = ON;
        PRAGMA busy_timeout = 2000;
      `)
      const version = Number((this.db.prepare('PRAGMA user_version').get() as Row)['user_version'])
      if (version > SCHEMA_VERSION) {
        throw new Error(`${file} was written by a newer Antimony (schema ${version})`)
      }
      if (version < 1) {
        this.transaction(() => {
          this.db.exec(schema)
          this.db.exec('PRAGMA user_version = 1')
        })
      }
      if (version < 2) {
        this.transaction(() => {
          this.db.exec(schema2)
          this.db.exec('PRAGMA user_version = 2')
        })
      }
    } catch (error) {
      // Windows can't move an open file aside.
      this.db.close()
      throw error
    }
  }

  get isOpen(): boolean {
    return this.db.isOpen
  }

  close(): void {
    if (this.db.isOpen) this.db.close()
  }

  private transaction<T>(body: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = body()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      // What was written is unknown now: write everything again next time.
      this.written.clear()
      throw error
    }
  }

  /** Writes what changed in the open stacks. Pages no longer in a stack's tree are marked closed. */
  sync(stacks: Iterable<Stack>, now: number): void {
    const dirty = [...stacks].flatMap((stack) => {
      if (stack.rootId === null) return []
      const before = this.written.get(stack.id)
      const props = JSON.stringify(propsOf(stack))
      const nodes = new Map<number, string>()
      let same = before?.props === props
      for (const node of Object.values(stack.nodes)) {
        const row = signature(node)
        nodes.set(node.id, row)
        same &&= before?.nodes.get(node.id) === row
      }
      same &&= before?.nodes.size === nodes.size
      return same ? [] : [{ stack, before, after: { props, nodes } }]
    })
    if (dirty.length === 0) return
    this.transaction(() => {
      for (const { stack, before, after } of dirty) {
        this.write(stack, before, after, now)
        this.written.set(stack.id, after)
      }
    })
  }

  private write(stack: Stack, before: Written | undefined, after: Written, now: number): void {
    this.db
      .prepare(
        `INSERT INTO stacks (id, props, last_used_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           props = excluded.props, last_used_at = excluded.last_used_at, closed_at = NULL`,
      )
      .run(stack.id, after.props, stack.lastUsedAt)
    const upsert = this.db.prepare(
      `INSERT INTO pages (stack_id, node_id, url, page_key, title, parent_id, opened_at, last_visited_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
       ON CONFLICT(stack_id, node_id) DO UPDATE SET
         page_key = CASE WHEN url = excluded.url THEN page_key ELSE excluded.page_key END,
         url = excluded.url, title = excluded.title, parent_id = excluded.parent_id,
         forgotten = forgotten AND last_visited_at = excluded.last_visited_at,
         last_visited_at = excluded.last_visited_at, closed_at = NULL`,
    )
    for (const node of Object.values(stack.nodes)) {
      if (before?.nodes.get(node.id) === after.nodes.get(node.id)) continue
      upsert.run(
        stack.id,
        node.id,
        node.url,
        this.keyOf(node.url),
        node.title,
        node.parentId,
        node.lastVisitedAt,
      )
    }
    // Without `before` (the first write after a start) the database says what was open.
    const open = before
      ? [...before.nodes.keys()]
      : (
          this.db
            .prepare('SELECT node_id FROM pages WHERE stack_id = ? AND closed_at IS NULL')
            .all(stack.id) as Row[]
        ).map((row) => Number(row['node_id']))
    const closePage = this.db.prepare(
      'UPDATE pages SET closed_at = ? WHERE stack_id = ? AND node_id = ?',
    )
    for (const nodeId of open) {
      if (!after.nodes.has(nodeId)) closePage.run(now, stack.id, nodeId)
    }
    this.dropForgotten()
  }

  /** Marks a stack closed. One without pages, or that only ever showed the home page, is dropped. */
  closeStack(stack: Stack, now: number): void {
    this.sync([stack], now)
    this.written.delete(stack.id)
    this.transaction(() => {
      this.db.prepare('UPDATE stacks SET closed_at = ? WHERE id = ?').run(now, stack.id)
      this.dropForgotten()
      const { n } = this.db
        .prepare('SELECT count(*) AS n FROM pages WHERE stack_id = ?')
        .get(stack.id) as { n: number }
      if (n === 0 || (stack.startRoot && n === 1)) this.drop(stack.id)
    })
  }

  /** At start: stacks recorded as open that aren't any more (a crash, a replaced stacks.json). */
  closeMissing(open: Set<string>): void {
    const rows = this.db.prepare('SELECT id FROM stacks WHERE closed_at IS NULL').all() as Row[]
    const missing = rows.map((row) => String(row['id'])).filter((id) => !open.has(id))
    if (missing.length === 0) return
    this.transaction(() => {
      const close = this.db.prepare('UPDATE stacks SET closed_at = last_used_at WHERE id = ?')
      for (const id of missing) close.run(id)
      this.dropForgotten()
      this.dropEmpty()
    })
  }

  private drop(stackId: string): void {
    this.db.prepare('DELETE FROM stacks WHERE id = ?').run(stackId)
  }

  private dropEmpty(): void {
    this.db.exec(`DELETE FROM stacks WHERE closed_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM pages WHERE stack_id = stacks.id)`)
  }

  /** Removes forgotten pages that are no longer open; their children move to their parents. */
  private dropForgotten(): void {
    const rows = this.db
      .prepare(
        `SELECT p.stack_id, p.node_id FROM pages p JOIN stacks s ON s.id = p.stack_id
         WHERE p.forgotten = 1 AND (p.closed_at IS NOT NULL OR s.closed_at IS NOT NULL)`,
      )
      .all() as { stack_id: string; node_id: number }[]
    const reparent = this.db.prepare(
      `UPDATE pages SET parent_id =
         (SELECT parent_id FROM pages WHERE stack_id = ?1 AND node_id = ?2)
       WHERE stack_id = ?1 AND parent_id = ?2`,
    )
    const remove = this.db.prepare('DELETE FROM pages WHERE stack_id = ? AND node_id = ?')
    for (const row of rows) {
      reparent.run(row.stack_id, row.node_id)
      remove.run(row.stack_id, row.node_id)
    }
  }

  /** A page was deleted from history: it goes here too, once it isn't open any more. */
  forgetPage(key: string): void {
    this.deletions++
    this.transaction(() => {
      // They may tell what the page was about.
      this.db
        .prepare(
          'DELETE FROM summaries WHERE stack_id IN (SELECT stack_id FROM pages WHERE page_key = ?)',
        )
        .run(key)
      this.db.prepare('UPDATE pages SET forgotten = 1 WHERE page_key = ?').run(key)
      this.dropForgotten()
      this.dropEmpty()
    })
  }

  /** History was cleared: closed stacks and pages go, open pages once they are closed. */
  clear(): void {
    this.deletions++
    this.transaction(() => {
      this.db.exec('DELETE FROM summaries')
      this.db.exec('DELETE FROM stacks WHERE closed_at IS NOT NULL')
      this.db.exec('UPDATE pages SET forgotten = 1')
      this.dropForgotten()
    })
    this.db.exec('VACUUM')
  }

  /** Deletes a closed stack; false if there is no such closed stack. */
  delete(stackId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM stacks WHERE id = ? AND closed_at IS NOT NULL')
      .run(stackId)
    return Number(result.changes) > 0
  }

  /** History keeps the page `from` as `to` now (the page named its canonical address). */
  rekey(from: string, to: string): void {
    this.db.prepare('UPDATE pages SET page_key = ? WHERE page_key = ?').run(to, from)
  }

  /** The history key of a recorded page, or null. */
  keyOfPage(stackId: string, nodeId: number): string | null {
    const row = this.db
      .prepare('SELECT page_key FROM pages WHERE stack_id = ? AND node_id = ?')
      .get(stackId, nodeId) as Row | undefined
    return row ? String(row['page_key']) : null
  }

  /**
   * Where to open the page history knows by this key: a stack that still has it open first, then
   * the one where it was visited last. The page itself comes before a translation of it.
   */
  findPage(key: string): { stackId: string; pageId: number } | null {
    const rows = this.db
      .prepare(
        `SELECT p.stack_id, p.node_id, p.url,
           p.closed_at IS NULL AND s.closed_at IS NULL AS open
         FROM pages p JOIN stacks s ON s.id = p.stack_id WHERE p.page_key = ?
         ORDER BY open DESC, p.last_visited_at DESC, p.node_id DESC`,
      )
      .all(key) as Row[]
    const best = rows[0]
    if (!best) return null
    const alike = rows.filter(
      (row) => row['stack_id'] === best['stack_id'] && row['open'] === best['open'],
    )
    const page = alike.find((row) => translationIn(String(row['url'])) === null) ?? best
    return { stackId: String(page['stack_id']), pageId: Number(page['node_id']) }
  }

  /** The history keys of a stack's pages, each once, last visited first. */
  pageKeys(stackId: string): { id: number; url: string; key: string }[] {
    const rows = this.db
      .prepare(
        `SELECT node_id, url, page_key, max(last_visited_at) AS at FROM pages
         WHERE stack_id = ? GROUP BY page_key ORDER BY at DESC, node_id DESC`,
      )
      .all(stackId) as Row[]
    return rows.map((row) => ({
      id: Number(row['node_id']),
      url: String(row['url']),
      key: String(row['page_key']),
    }))
  }

  /**
   * What a model may read to summarise these stacks (nothing of pages deleted from history), and
   * `store` to keep what it wrote, by stack id; it keeps nothing if pages were deleted meanwhile.
   */
  summarySources(stackIds: readonly string[]): {
    stacks: (StackSummarySource & { id: string })[]
    store: (summaries: ReadonlyMap<string, string>) => void
  } {
    const { deletions } = this
    const read = this.db.prepare(
      `SELECT p.title, p.url, p.forgotten, s.props
       FROM pages p JOIN stacks s ON s.id = p.stack_id WHERE p.stack_id = ? ORDER BY p.node_id`,
    )
    const counts = new Map<string, number>()
    const stacks = stackIds.flatMap((id) => {
      const rows = read.all(id) as Row[]
      counts.set(id, rows.length)
      const pages = rows
        .filter((row) => row['forgotten'] === 0)
        .map((row) => ({ title: String(row['title']), url: String(row['url']) }))
      if (pages.length === 0) return []
      const { name } = JSON.parse(String(rows[0]!['props'])) as Partial<Stack>
      return [{ id, name: name ?? '', pages }]
    })
    const store = (summaries: ReadonlyMap<string, string>) => {
      if (this.deletions !== deletions) return
      this.transaction(() => {
        const write = this.db.prepare(
          `INSERT OR REPLACE INTO summaries (stack_id, text, pages)
           SELECT id, ?2, ?3 FROM stacks WHERE id = ?1`,
        )
        for (const [id, text] of summaries) write.run(id, text, counts.get(id) ?? 0)
      })
    }
    return { stacks, store }
  }

  /** A closed stack's fields, to restore it; null if there is no such closed stack. */
  closedProps(stackId: string): unknown {
    const row = this.db
      .prepare('SELECT props FROM stacks WHERE id = ? AND closed_at IS NOT NULL')
      .get(stackId) as Row | undefined
    return row ? JSON.parse(String(row['props'])) : null
  }

  /** Every page ever open in a stack, in the order they were opened. */
  pages(stackId: string): (RecordedPage & RecordedNode)[] {
    const rows = this.db
      .prepare(
        `SELECT p.*, s.closed_at AS stack_closed_at FROM pages p JOIN stacks s ON s.id = p.stack_id
         WHERE p.stack_id = ? ORDER BY p.node_id`,
      )
      .all(stackId) as Row[]
    return rows.map((row) => ({
      id: Number(row['node_id']),
      url: String(row['url']),
      title: String(row['title']),
      parentId: row['parent_id'] === null ? null : Number(row['parent_id']),
      openedAt: Number(row['opened_at']),
      lastVisitedAt: Number(row['last_visited_at']),
      closed: row['closed_at'] !== null,
    }))
  }

  /**
   * All recorded stacks, last used first; with a query those whose name, or one of whose pages,
   * has every word.
   */
  list(query: string): RecordedStack[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, m.text AS summary, m.pages AS summary_pages
         FROM stacks s LEFT JOIN summaries m ON m.stack_id = s.id ORDER BY s.last_used_at DESC`,
      )
      .all() as Row[]
    const pages = new Map<string, { title: string; url: string }[]>()
    for (const row of this.db
      .prepare('SELECT stack_id, title, url FROM pages ORDER BY stack_id, node_id')
      .all() as { stack_id: string; title: string; url: string }[]) {
      const known = pages.get(row.stack_id)
      if (known) known.push(row)
      else pages.set(row.stack_id, [row])
    }
    const words = queryWords(query)
    return rows.flatMap((row) => {
      const id = String(row['id'])
      const own = pages.get(id) ?? []
      const props = JSON.parse(String(row['props'])) as Partial<Stack>
      const name = props.name ?? ''
      const named = words.every((word) => name.toLowerCase().includes(word))
      if (own.length === 0 || (!named && searchPages(own, query).length === 0)) return []
      return [
        {
          id,
          name,
          title: own[0]!.title || own[0]!.url,
          pages: own.length,
          ...(isStackColor(props.color) && { color: props.color }),
          ...badgeLook(
            {
              ...(isStackIcon(props.ownIcon) && { ownIcon: props.ownIcon }),
              ...(isSiteIcon(props.siteIcon) && { siteIcon: props.siteIcon }),
            },
            // Named after the page opened from the home page.
            (own[props.startRoot ? 1 : 0] ?? own[0]!).url,
          ),
          lastUsedAt: Number(row['last_used_at']),
          closedAt: row['closed_at'] === null ? null : Number(row['closed_at']),
          named,
          summary: row['summary'] === null ? titlesSummary(own) : String(row['summary']),
          summarized: row['summary_pages'] === own.length,
        },
      ]
    })
  }
}
