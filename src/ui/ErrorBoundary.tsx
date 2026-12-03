import { Component, type ComponentChildren } from 'preact'
import { t } from '../i18n'

/** Shown instead of the whole app when a component fails, and when the editor cannot even start. */
export function FatalScreen({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return (
    <div class="fatal" role="alert">
      <h1>{t('fatal.title')}</h1>
      <p>{t('fatal.text')}</p>
      {message && <pre>{message}</pre>}
      <div class="fatal-actions">
        <button type="button" class="primary" onClick={() => location.reload()}>
          {t('fatal.reload')}
        </button>
      </div>
    </div>
  )
}

interface Props {
  children?: ComponentChildren
}

interface State {
  error: Error | null
}

/**
 * Keeps a failing panel from blanking the whole editor. The project data is saved independently of the UI, so a
 * reload is the reasonable way out; at least the failure is explained instead of showing an empty page.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  componentDidCatch(error: Error) {
    console.error('Editor UI failed', error)
    this.setState({ error })
  }

  render() {
    if (this.state.error) return <FatalScreen error={this.state.error} />
    return this.props.children
  }
}
