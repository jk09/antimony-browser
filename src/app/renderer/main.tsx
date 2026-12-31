import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { windowTitle } from '../../shared/build-info'
import { Ribbon } from '../../features/menu/ui/Ribbon'
import { App } from './App'
import { Guard } from './Guard'
import { StackWindow } from './StackWindow'
import './styles.css'

// The window title follows the chrome UI's document title.
document.title = windowTitle

// The window of a single stack loads the same document with ?view=stack (src/app/main/index.ts).
const ownWindow = new URLSearchParams(location.search).get('view') === 'stack'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Guard part="The ribbon">
      <Ribbon />
    </Guard>
    <Guard part="Antimony’s interface">{ownWindow ? <StackWindow /> : <App />}</Guard>
  </StrictMode>,
)
