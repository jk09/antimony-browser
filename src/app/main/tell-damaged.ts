import { basename } from 'node:path'
import { dialog, shell, type BrowserWindow } from 'electron'
import { takeDamaged } from './damaged-files'

/** What each stored file holds, in the user's words. */
const contentsOf: Record<string, string> = {
  'stacks.json': 'your open stacks',
  'stack-history.sqlite': 'the history of closed stacks',
  'history.sqlite': 'your browsing history',
  'history-settings.json': 'the history settings',
  'passwords.json': 'your saved logins',
  'skills.json': 'your macros',
  'agent-settings.json': 'the assistant’s settings',
  'viewer-settings.json': 'the viewer’s settings',
  'prompt-history.json': 'what you typed in the prompt before',
  'appearance.json': 'your theme',
  'welcome.json': 'whether you finished the welcome page',
}

/** Tells the user once which stored data couldn't be read and where the damaged files are. */
export async function tellDamaged(window: BrowserWindow): Promise<void> {
  if (window.isDestroyed()) return
  const told = takeDamaged()
  if (told.length === 0) return
  try {
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      title: 'Damaged data',
      message: 'Some of Antimony’s saved data was damaged and couldn’t be read.',
      detail: [
        'Antimony started without:',
        ...told.map(({ file }) => `• ${contentsOf[basename(file)] ?? basename(file)}`),
        '',
        'The damaged files were kept:',
        ...told.map(({ aside }) => aside),
      ].join('\n'),
      buttons: ['OK', 'Show the files'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (response === 1) shell.showItemInFolder(told[0]!.aside)
  } catch (error) {
    console.error('Could not tell about the damaged files', error)
  }
}
