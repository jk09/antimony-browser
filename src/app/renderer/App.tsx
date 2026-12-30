import { ActingFrame } from '../../features/agent/ui/ActingFrame'
import { DebugPanel } from '../../features/agent/ui/DebugPanel'
import { AppearanceView } from '../../features/appearance/ui/AppearanceView'
import { ThemeApplier } from '../../features/appearance/ui/ThemeApplier'
import { ThemePicker } from '../../features/appearance/ui/ThemePicker'
import { FindBar } from '../../features/find/ui/FindBar'
import { HistoryView } from '../../features/history/ui/HistoryView'
import { MapView } from '../../features/history/ui/MapView'
import { RecallView } from '../../features/history/ui/RecallView'
import { PageArea } from '../../features/navigation/ui/PageArea'
import { PasswordsView } from '../../features/passwords/ui/PasswordsView'
import { SkillsView } from '../../features/skills/ui/SkillsView'
import { StackHistoryView } from '../../features/stacks/ui/StackHistoryView'
import { StackOverview } from '../../features/stacks/ui/StackOverview'
import { StacksPanel } from '../../features/stacks/ui/StacksPanel'
import { ImportStep } from '../../features/import/ui/ImportStep'
import { ViewerBar } from '../../features/viewer/ui/ViewerBar'
import { WelcomeView } from '../../features/welcome/ui/WelcomeView'
import { Assistant } from './Assistant'

/**
 * The chrome UI: the current stack's pages on the left, the page area (the page view is
 * laid over it), then the debugger, then the assistant panel on the right. Features mount their UI here.
 */
export function App() {
  const { chrome, electron } = window.antimony.versions
  return (
    <div className="shell">
      <ThemeApplier />
      <StacksPanel />
      {/* Before the assistant panel, so it gives the page back before the field of view covers it. */}
      <StackOverview />
      <div className="shell-main">
        <div className="workspace">
          <ActingFrame>
            <div className="page-column">
              <PageArea>
                <p>
                  Chromium {chrome} · Electron {electron}
                </p>
              </PageArea>
              <ViewerBar />
              <FindBar />
            </div>
          </ActingFrame>
          <HistoryView />
          <RecallView />
          <MapView />
          <StackHistoryView />
          <SkillsView />
          <PasswordsView />
          <WelcomeView themeStep={<ThemePicker />} importStep={<ImportStep />} />
          <AppearanceView />
          <DebugPanel />
        </div>
        <Assistant />
      </div>
    </div>
  )
}
