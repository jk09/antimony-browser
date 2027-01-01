import { NsisUpdater } from 'electron-updater'
import type { Engine } from './updater'

/** Updates from this repository's GitHub releases: app-update.yml, written by electron-builder. */
export function nsisEngine(): Engine {
  const updater = new NsisUpdater()
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = true
  updater.disableWebInstaller = true
  // electron-updater would send an id of this installation, for staged releases we don't make.
  updater.requestHeaders = { 'x-user-staging-id': 'none' }
  return {
    async check() {
      const result = await updater.checkForUpdates()
      return result?.isUpdateAvailable ? result.updateInfo.version : null
    },
    async download(onPercent) {
      const listener = ({ percent }: { percent: number }) => onPercent(percent)
      updater.on('download-progress', listener)
      try {
        await updater.downloadUpdate()
      } finally {
        updater.off('download-progress', listener)
      }
    },
    // Not silent: the installer shows that it works while the browser is closed.
    install: () => updater.quitAndInstall(false, true),
  }
}
