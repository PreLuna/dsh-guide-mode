/** Stable error codes for the guide core and the tool adapter. */

export class GuideStateError extends Error {
  /**
   * @param {string} code stable error code.
   * @param {string} message user/model-readable reason.
   * @param {string} [path] JSON path or field name.
   * @param {object} [details] optional extra diagnostics.
   */
  constructor(code, message, path, details) {
    super(message)
    this.name = 'GuideStateError'
    this.code = code
    this.path = path
    this.details = details
  }
}

/**
 * Throw one coded error.
 * @param {string} code
 * @param {string} message
 * @param {string} [path]
 * @param {object} [details]
 * @returns {never}
 */
export function fail(code, message, path, details) {
  throw new GuideStateError(code, message, path, details)
}
