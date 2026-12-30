import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ showMessageBox: vi.fn(), showItemInFolder: vi.fn() }))
vi.mock('electron', () => ({
  dialog: { showMessageBox: electron.showMessageBox },
  shell: { showItemInFolder: electron.showItemInFolder },
}))
const { openOrSetAside } = await import('./damaged-files')
const { createJsonStore } = await import('./json-store')
const { tellDamaged } = await import('./tell-damaged')

it('tells once what was damaged and shows where the files are', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const window = { isDestroyed: () => false } as never
  await tellDamaged(window)
  expect(electron.showMessageBox).not.toHaveBeenCalled()

  const dir = mkdtempSync(join(tmpdir(), 'damaged-'))
  writeFileSync(join(dir, 'stacks.json'), '{broken')
  createJsonStore(join(dir, 'stacks.json'), { parse: (raw) => raw, fallback: () => null })
  writeFileSync(join(dir, 'history.sqlite'), 'garbage')
  let tries = 0
  const opened = openOrSetAside(join(dir, 'history.sqlite'), () => {
    if (++tries === 1) throw new Error('file is not a database')
    return 'fresh'
  })
  expect(opened).toBe('fresh')

  electron.showMessageBox.mockResolvedValue({ response: 1 })
  await tellDamaged(window)
  await tellDamaged(window)
  expect(electron.showMessageBox).toHaveBeenCalledOnce()
  const { detail } = electron.showMessageBox.mock.calls[0]![1] as { detail: string }
  expect(detail).toContain('your open stacks')
  expect(detail).toContain('your browsing history')
  const aside = electron.showItemInFolder.mock.calls[0]![0] as string
  expect(detail).toContain(aside)
  expect(readFileSync(aside, 'utf8')).toBe('{broken')
})
