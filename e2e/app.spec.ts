import { _electron as electron, expect, test } from '@playwright/test'
import { newProfile } from './profile'

// Chromium refuses to run as root with its sandbox on (e.g. in containers); CI runs as a normal user.
const args = ['.', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])]

test('opens the browser window with the chrome UI', async () => {
  const app = await electron.launch({ args: [...args, `--user-data-dir=${newProfile()}`] })
  try {
    const window = await app.firstWindow()
    // The page and its tab come first; the version is the app's, not the commit.
    const title = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle())
    await expect.poll(title).toMatch(/(^| – )Antimony \d+\.\d+\.\d+$/)
    await expect(window.getByTestId('content')).toContainText('Chromium')
    // Stacks on the left, the assistant panel with its prompt ready on the right, no toolbar on top.
    await expect(window.getByRole('complementary', { name: 'Page list' })).toBeVisible()
    await expect(window.getByRole('complementary', { name: 'Assistant' })).toBeVisible()
    await expect(window.getByRole('textbox', { name: 'Prompt' })).toBeVisible()
    await expect(window.getByTestId('toolbar')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
