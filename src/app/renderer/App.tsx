import { ActingFrame } from '../../features/agent/ui/ActingFrame'
import { DebugPanel } from '../../features/agent/ui/DebugPanel'
import { ResultView } from '../../features/agent/ui/ResultView'
import { AppearanceView } from '../../features/appearance/ui/AppearanceView'
import { ThemeApplier } from '../../features/appearance/ui/ThemeApplier'
import { ThemePicker } from '../../features/appearance/ui/ThemePicker'
import { HistoryView } from '../../features/history/ui/HistoryView'
import { MapView } from '../../features/history/ui/MapView'
import { RecallView } from '../../features/history/ui/RecallView'
import { PageArea } from '../../features/navigation/ui/PageArea'
import { AssistantPanel } from '../../features/prompt/ui/AssistantPanel'
import { PromptHost } from '../../features/prompt/ui/PromptHost'
import { SkillsView } from '../../features/skills/ui/SkillsView'
import { StackHeader } from '../../features/stacks/ui/StackHeader'
import { ImportStep } from '../../features/import/ui/ImportStep'
import { WelcomeView } from '../../features/welcome/ui/WelcomeView'

/**
 * The chrome UI: page area on the left (the page view is laid over it), then the debugger, then
 * the side panel on the right (hidden by default); the prompt opens over the page area. Features
 * mount their UI here.
 */
export function App() {
  const { chrome, electron } = window.antimony.versions
  return (
    <div className="shell">
      <ThemeApplier />
      <div className="workspace">
        <ActingFrame>
          <PageArea>
            <p>
              Chromium {chrome} · Electron {electron}
            </p>
          </PageArea>
        </ActingFrame>
        <ResultView />
        <RecallView />
        <MapView />
        <SkillsView />
        <WelcomeView themeStep={<ThemePicker />} importStep={<ImportStep />} />
        <AppearanceView />
        <DebugPanel />
      </div>
      <AssistantPanel header={<StackHeader />} overlay={<HistoryView />} />
      <PromptHost />
    </div>
  )
}
