/** Normalized adapter configuration. No host schemastery dependency. */

export const DEFAULT_STATE_PATH = '.guide/PROJECT.md'

function positiveInteger(value, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(number) && number > 0 ? number : fallback
}

/**
 * @param {object} [raw] the preset row's config.
 * @returns {{statePath: string, maxStateBlockChars: number}}
 */
export function resolveGuideConfig(raw = {}) {
  const statePath = typeof raw?.statePath === 'string' && raw.statePath.trim() !== ''
    ? raw.statePath.trim()
    : DEFAULT_STATE_PATH
  return {
    statePath,
    maxStateBlockChars: positiveInteger(raw?.maxStateBlockChars, 4000),
  }
}
