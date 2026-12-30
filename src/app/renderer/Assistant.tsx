import { Conversation } from '../../features/agent/ui/Conversation'
import { NoteView } from '../../features/history/ui/NoteView'
import { SaveBar } from '../../features/passwords/ui/SaveBar'
import { AssistantPanel } from '../../features/prompt/ui/AssistantPanel'
import { ViewerButton } from '../../features/viewer/ui/ViewerButton'

/** The assistant panel with what the other features show in it; the same in every window. */
export function Assistant({ startShown = true }: { startShown?: boolean }) {
  return (
    <AssistantPanel
      startShown={startShown}
      pageActions={<ViewerButton />}
      notice={
        <>
          <SaveBar />
          <NoteView />
        </>
      }
      conversation={(fillPrompt) => <Conversation onCommand={fillPrompt} />}
    />
  )
}
