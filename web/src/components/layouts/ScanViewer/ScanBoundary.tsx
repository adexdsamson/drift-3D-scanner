import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { Scan } from '@/types/scan'

type Props = {
  /** Another scan gets a new try. */
  scan: Scan
  onFail: () => void
  /** Pixels covered by panels. The message is centred in what is left. */
  insetRight: number
  insetBottom: number
  children: ReactNode
}
type State = { failed: 'browser' | 'view' | null; scan: Scan }

const hasWebGL = () => document.createElement('canvas').getContext('webgl2') !== null

const WORDS = {
  browser: {
    title: 'This browser can’t show 3D',
    body: 'Turn on hardware acceleration in its settings, or open this page in another browser.',
  },
  view: { title: 'The 3D view stopped working', body: 'Reload the page to try again.' },
}

/** Shows a message in place of the scan when it can't be drawn. What is around it stays usable. */
export class ScanBoundary extends Component<Props, State> {
  state: State = { failed: null, scan: this.props.scan }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: hasWebGL() ? 'view' : 'browser' }
  }

  static getDerivedStateFromProps({ scan }: Props, state: State): State | null {
    return scan === state.scan ? null : { failed: null, scan }
  }

  componentDidCatch() {
    this.props.onFail()
  }

  render() {
    const { children, insetRight, insetBottom } = this.props
    if (!this.state.failed) return children
    const { title, body } = WORDS[this.state.failed]
    return (
      <div
        className="grid size-full place-items-center bg-viewport"
        style={{ paddingRight: insetRight, paddingBottom: insetBottom }}
      >
        <div role="alert" className="m-3 grid max-w-sm justify-items-start gap-2 text-sm">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="mb-2 text-muted-foreground">{body}</p>
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
        </div>
      </div>
    )
  }
}
