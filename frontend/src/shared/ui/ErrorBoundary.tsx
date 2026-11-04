import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  /** What to show instead of the failed subtree; `reset` renders the children again. */
  fallback: (reset: () => void) => ReactNode
  children: ReactNode
}

/**
 * A local error boundary: a failing part of a page (a lazy chunk that did not load, a
 * render error) shows `fallback` while the rest of the page keeps working.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  reset = () => this.setState({ failed: false })

  render() {
    return this.state.failed ? this.props.fallback(this.reset) : this.props.children
  }
}
