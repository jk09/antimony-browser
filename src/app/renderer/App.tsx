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
import { UnresponsiveBar } from '../../features/navigation/ui/PageProblem'
import { PasswordsView } from '../../features/passwords/ui/PasswordsView'
import { ScriptEnded, ScriptLine } from '../../features/scripts/ui/ScriptLine'
import { SkillsView } from '../../features/skills/ui/SkillsView'
import { StackHistoryView } from '../../features/stacks/ui/StackHistoryView'
import { StackOverview } from '../../features/stacks/ui/StackOverview'
import { StacksPanel } from '../../features/stacks/ui/StacksPanel'
import { ImportStep } from '../../features/import/ui/ImportStep'
import { ViewerBar } from '../../features/viewer/ui/ViewerBar'
import { WelcomeView } from '../../features/welcome/ui/WelcomeView'
import { Assistant } from './Assistant'
import { Guard } from './Guard'

/**
 * The chrome UI: the current stack's pages on the left, the page area (the page view is
 * laid over it), then the debugger, then the assistant panel on the right. Features mount their UI here.
 */
export function App() {
  const { chrome, electron } = window.antimony.versions
  return (
    <div className="shell">
      <ThemeApplier />
      <Guard part="The list of pages">
        <StacksPanel />
      </Guard>
      {/* Before the assistant panel, so it gives the page back before the field of view covers it. */}
      <Guard part="The overview of all tabs">
        <StackOverview />
      </Guard>
      <div className="shell-main">
        <div className="workspace">
          <ActingFrame>
            <div className="page-column">
              <Guard part="The line above the result">
                <ScriptLine />
              </Guard>
              <PageArea>
                <p>
                  Chromium {chrome} · Electron {electron}
                </p>
                <ScriptEnded />
              </PageArea>
              <UnresponsiveBar />
              <Guard part="The bar under the page">
                <ViewerBar />
                <FindBar />
              </Guard>
            </div>
          </ActingFrame>
          <Guard part="The history page">
            <HistoryView />
          </Guard>
          <Guard part="The recall page">
            <RecallView />
          </Guard>
          <Guard part="The map">
            <MapView />
          </Guard>
          <Guard part="The tab history page">
            <StackHistoryView />
          </Guard>
          <Guard part="The skills page">
            <SkillsView />
          </Guard>
          <Guard part="The passwords page">
            <PasswordsView />
          </Guard>
          <Guard part="The welcome page">
            <WelcomeView themeStep={<ThemePicker />} importStep={<ImportStep />} />
          </Guard>
          <Guard part="The appearance page">
            <AppearanceView />
          </Guard>
          <Guard part="The debugger">
            <DebugPanel />
          </Guard>
        </div>
        <Guard part="The assistant">
          <Assistant />
        </Guard>
      </div>
    </div>
  )
}
