import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  /** What the part is, for the message: "The assistant". */
  part: string
  children: ReactNode
}

/** Keeps a bug in one part of the chrome UI from blanking the rest: a message takes its place. */
export class Guard extends Component<Props, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: Error, { componentStack }: ErrorInfo) {
    console.error(`${this.props.part} stopped working`, error, componentStack)
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <section className="broken-part" role="alert">
        <p>{this.props.part} stopped working because of a bug in Antimony.</p>
        <button type="button" onClick={() => location.reload()}>
          Reload the interface
        </button>
      </section>
    )
  }
}
