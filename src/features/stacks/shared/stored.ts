// Validation of stacks.json. Pure: no electron, Node or React imports.
import { DEFAULT_HOME, type SavedRun, type Stack, type StackFolder, type StackNode } from '../ipc'
import { parseFolders } from './folders'
import { isSiteIcon, isStackColor, isStackIcon } from './look'

/**
 * The stacks.json format. Version 2 files store the home page the user chose, null included;
 * older ones without a home page get the default. Version 3 files keep the stacks in the user's
 * order; older ones are put in most-recently-used order once.
 */
export const STACKS_FILE_VERSION = 3

/** stacks.json: the stacks in their order, which one is current and the home page new stacks open at. */
export interface StoredStacks {
  version: typeof STACKS_FILE_VERSION
  current: string | null
  stacks: Stack[]
  home: string | null
  /** The pages are shown as breadcrumbs, not as a list. */
  breadcrumbs?: true
  /** Folders of stacks; missing without any. */
  folders?: StackFolder[]
  /** The overview shows the stacks by folder. */
  folderView?: true
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

const isWebUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\//i.test(value)

function fail(message: string): never {
  throw new TypeError(`stacks.json: ${message}`)
}

function parseNode(key: string, raw: unknown): StackNode {
  if (!isRecord(raw)) fail(`node ${key} is not an object`)
  const { id, url, title, parentId, children, lastVisitedAt } = raw
  if (!isId(id) || String(id) !== key) fail(`node ${key} has a wrong id`)
  if (!isWebUrl(url)) fail(`node ${key} has no web URL`)
  if (typeof title !== 'string') fail(`node ${key} has no title`)
  if (parentId !== null && !isId(parentId)) fail(`node ${key} has a wrong parent`)
  if (!Array.isArray(children) || !children.every(isId)) fail(`node ${key} has wrong children`)
  if (typeof lastVisitedAt !== 'number') fail(`node ${key} has no visit time`)
  return { id, url, title, parentId, children: [...children], lastVisitedAt }
}

/** A tab of a saved script; anything else has to have been a tab with pages. */
function parseScript(raw: unknown): { title: string; saved: SavedRun } | null {
  if (!isRecord(raw) || typeof raw['title'] !== 'string' || !isRecord(raw['saved'])) return null
  const { name, params } = raw['saved']
  if (typeof name !== 'string' || !isRecord(params)) return null
  const values = Object.entries(params)
  if (!values.every((entry): entry is [string, string] => typeof entry[1] === 'string')) return null
  return { title: raw['title'], saved: { name, params: Object.fromEntries(values) } }
}

export function parseStack(raw: unknown): Stack {
  if (!isRecord(raw)) fail('a stack is not an object')
  const {
    id,
    name,
    nodes,
    rootId,
    activeId,
    nextNodeId,
    lastUsedAt,
    startRoot,
    searchName,
    imported,
    color,
    ownIcon,
    siteIcon,
    folderId,
    script,
  } = raw
  if (typeof id !== 'string' || !id) fail('a stack has no id')
  if (name !== null && typeof name !== 'string') fail(`stack ${id} has a wrong name`)
  if (!isRecord(nodes)) fail(`stack ${id} has no nodes`)
  const parsed: Record<number, StackNode> = {}
  for (const [key, node] of Object.entries(nodes)) parsed[Number(key)] = parseNode(key, node)
  const known = (ref: unknown) => ref === null || (isId(ref) && parsed[ref] !== undefined)
  for (const node of Object.values(parsed)) {
    if (
      !known(node.parentId) ||
      !node.children.every((child) => parsed[child]?.parentId === node.id)
    ) {
      fail(`stack ${id} has a broken tree`)
    }
  }
  if (!known(rootId) || !known(activeId) || (rootId === null) !== (activeId === null)) {
    fail(`stack ${id} has a wrong root or active node`)
  }
  if (rootId !== null && parsed[rootId as number]!.parentId !== null)
    fail(`stack ${id} root has a parent`)
  if (!isId(nextNodeId) || Object.keys(parsed).some((key) => Number(key) >= nextNodeId)) {
    fail(`stack ${id} has a wrong next node id`)
  }
  if (typeof lastUsedAt !== 'number') fail(`stack ${id} has no last use time`)
  if (startRoot !== undefined && typeof startRoot !== 'boolean')
    fail(`stack ${id} has a wrong startRoot`)
  if (imported !== undefined && (typeof imported !== 'number' || !Number.isFinite(imported))) {
    fail(`stack ${id} has a wrong imported time`)
  }
  const result = parseScript(script)
  return {
    id,
    name,
    nodes: parsed,
    rootId: rootId as number | null,
    activeId: activeId as number | null,
    nextNodeId,
    lastUsedAt,
    ...(startRoot === true && { startRoot }),
    ...(searchName === true && { searchName }),
    ...(typeof imported === 'number' && { imported }),
    // An unknown look (from another version) isn't worth losing the stack for: it gets a new one.
    ...(isStackColor(color) && { color }),
    ...(isStackIcon(ownIcon) && { ownIcon }),
    ...(isSiteIcon(siteIcon) && {
      siteIcon: { host: siteIcon.host, image: siteIcon.image },
    }),
    ...(typeof folderId === 'string' && { folderId }),
    ...(result && { script: result }),
  }
}

export function parseStoredStacks(raw: unknown): StoredStacks {
  if (!isRecord(raw) || !Array.isArray(raw['stacks'])) fail('expected { current, stacks }')
  const stacks = raw['stacks'].map(parseStack)
  const version = typeof raw['version'] === 'number' ? raw['version'] : 1
  if (version < 3) stacks.sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  const folders = parseFolders(raw['folders'])
  for (const stack of stacks) {
    if (!folders.some((folder) => folder.id === stack.folderId)) delete stack.folderId
  }
  const current = raw['current']
  if (current !== null && typeof current !== 'string') fail('current is not a stack id')
  // Before version 2 a missing home page was saved as null, which isn't a choice: the default.
  // One that isn't a web URL is dropped.
  const chosen = version >= 2
  const home = isWebUrl(raw['home']) ? raw['home'] : chosen ? null : DEFAULT_HOME
  return {
    version: STACKS_FILE_VERSION,
    current: stacks.some((stack) => stack.id === current) ? current : null,
    stacks,
    home,
    ...(raw['breadcrumbs'] === true && { breadcrumbs: true as const }),
    ...(folders.length > 0 && { folders }),
    ...(raw['folderView'] === true && { folderView: true as const }),
  }
}
