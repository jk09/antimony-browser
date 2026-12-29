import { ActingFrame } from '../../features/agent/ui/ActingFrame'
import { Conversation } from '../../features/agent/ui/Conversation'
import { DebugPanel } from '../../features/agent/ui/DebugPanel'
import { AppearanceView } from '../../features/appearance/ui/AppearanceView'
import { ThemeApplier } from '../../features/appearance/ui/ThemeApplier'
import { ThemePicker } from '../../features/appearance/ui/ThemePicker'
import { HistoryView } from '../../features/history/ui/HistoryView'
import { MapView } from '../../features/history/ui/MapView'
import { NoteView } from '../../features/history/ui/NoteView'
import { RecallView } from '../../features/history/ui/RecallView'
import { AddressBar } from '../../features/navigation/ui/AddressBar'
import { PageArea } from '../../features/navigation/ui/PageArea'
import { KeyButton } from '../../features/passwords/ui/KeyButton'
import { PasswordsView } from '../../features/passwords/ui/PasswordsView'
import { SaveBar } from '../../features/passwords/ui/SaveBar'
import { AssistantPanel } from '../../features/prompt/ui/AssistantPanel'
import { SkillsView } from '../../features/skills/ui/SkillsView'
import { StackHistoryView } from '../../features/stacks/ui/StackHistoryView'
import { StackOverview } from '../../features/stacks/ui/StackOverview'
import { StacksPanel } from '../../features/stacks/ui/StacksPanel'
import { ImportStep } from '../../features/import/ui/ImportStep'
import { WelcomeView } from '../../features/welcome/ui/WelcomeView'

/**
 * The chrome UI: the current stack's pages on the left, the address bar over the page area (the page
 * view is laid over the area), then the debugger, then the assistant panel on the right. Features mount their UI here.
 */
export function App() {
  const { chrome, electron } = window.antimony.versions
  return (
    <div className="shell">
      <ThemeApplier />
      <StacksPanel />
      {/* Before the assistant panel, so it gives the page back before the field of view covers it. */}
      <StackOverview />
      <div className="workspace">
        <ActingFrame>
          <div className="page-column">
            <div className="address-row">
              <AddressBar />
              <KeyButton />
            </div>
            <PageArea>
              <p>
                Chromium {chrome} · Electron {electron}
              </p>
            </PageArea>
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
      <AssistantPanel
        notice={
          <>
            <SaveBar />
            <NoteView />
          </>
        }
        conversation={(fillPrompt) => <Conversation onCommand={fillPrompt} />}
      />
    </div>
  )
}
