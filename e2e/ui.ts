import { expect, type ElectronApplication, type Page } from '@playwright/test'

/** URLs of the page views: every WebContents except the chrome UI's and the corner badge's. */
export const pageUrls = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, webContents }) => {
    const chromeUi = BrowserWindow.getAllWindows()[0]!.webContents
    return webContents
      .getAllWebContents()
      .filter((contents) => contents !== chromeUi && !contents.getURL().startsWith('data:'))
      .map((contents) => contents.getURL())
  })

/** The corner badge's text, or '' while it is not in the window. */
export const badgeText = (app: ElectronApplication) =>
  app.evaluate(async ({ BrowserWindow }) => {
    const badge = BrowserWindow.getAllWindows()[0]!.contentView.children.find((view) =>
      (view as Electron.WebContentsView).webContents?.getURL().startsWith('data:'),
    ) as Electron.WebContentsView | undefined
    if (!badge) return ''
    return (await badge.webContents.executeJavaScript(
      'document.getElementById("t").textContent',
    )) as string
  })

/** Clicks a File menu item by id. */
export const clickMenu = (app: ElectronApplication, id: string) =>
  app.evaluate(({ Menu }, id) => Menu.getApplicationMenu()!.getMenuItemById(id)!.click(), id)

/**
 * Opens the prompt popup (File → Prompt…, Ctrl/Cmd+L) and returns its textbox. Clicks until it is
 * focused: the UI subscribes after it loads, and a second click closes the popup again.
 */
export async function openPrompt(app: ElectronApplication, window: Page) {
  const prompt = window.getByRole('textbox', { name: 'Prompt' })
  await expect(async () => {
    if (!(await prompt.isVisible())) await clickMenu(app, 'prompt')
    await expect(prompt).toBeFocused({ timeout: 1000 })
  }).toPass()
  return prompt
}

/** Shows the side panel (stacks tree), hidden at start; Ctrl/Cmd+B. */
export async function showPanel(app: ElectronApplication, window: Page) {
  const panel = window.getByRole('complementary', { name: 'Stacks' })
  await expect(async () => {
    if (!(await panel.isVisible())) await clickMenu(app, 'prompt-toggle')
    await expect(panel).toBeVisible({ timeout: 1000 })
  }).toPass()
  return panel
}
