/** Remembers, in this browser tab, that somebody closed one of the cards that point into the world: the offer of the
 *  experiment mode, and the note on a world that starts paused. The tab, not the browser: a new lesson shows them
 *  again, a closed card stays closed for the rest of the lesson. */
const EXPERIMENT_KEY = 'miniworlds-editor.experimentHintClosed'
const PAUSED_KEY = 'miniworlds-editor.worldPausedHintClosed'

function remembered(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function remember(key: string): void {
  try {
    sessionStorage.setItem(key, '1')
  } catch {
    /* the card may come back on the next visit, which is harmless */
  }
}

export function isExperimentHintClosed(): boolean {
  return remembered(EXPERIMENT_KEY)
}

export function closeExperimentHint(): void {
  remember(EXPERIMENT_KEY)
}

export function isWorldPausedHintClosed(): boolean {
  return remembered(PAUSED_KEY)
}

export function closeWorldPausedHint(): void {
  remember(PAUSED_KEY)
}
