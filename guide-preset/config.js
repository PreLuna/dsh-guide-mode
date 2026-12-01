/** Normalized adapter configuration. No host schemastery dependency. */

export const DEFAULT_STATE_PATH = '.guide/PROJECT.md'
export const DEFAULT_TEST_TIMEOUT_MS = 300000
export const MIN_TEST_TIMEOUT_MS = 60000
export const MAX_TEST_TIMEOUT_MS = 1800000

function testTimeout(value) {
  if (value === undefined) return DEFAULT_TEST_TIMEOUT_MS
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  if (!Number.isInteger(number) || number < MIN_TEST_TIMEOUT_MS || number > MAX_TEST_TIMEOUT_MS) {
    throw new Error('GUIDE_CONFIG: testTimeoutMs 必须为 60000–1800000 的整数毫秒数，不能关闭时限')
  }
  return number
}

function positiveInteger(value, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(number) && number > 0 ? number : fallback
}

/**
 * @param {object} [raw] the preset row's config.
 * @returns {{statePath: string, maxStateBlockChars: number, failureThreshold: number, testTimeoutMs: number}}
 */
export function resolveGuideConfig(raw = {}) {
  const statePath = typeof raw?.statePath === 'string' && raw.statePath.trim() !== ''
    ? raw.statePath.trim()
    : DEFAULT_STATE_PATH
  return {
    statePath,
    maxStateBlockChars: positiveInteger(raw?.maxStateBlockChars, 4000),
    failureThreshold: positiveInteger(raw?.failureThreshold, 3),
    testTimeoutMs: testTimeout(raw?.testTimeoutMs),
  }
}
