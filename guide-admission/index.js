/**
 * Host half of the guidance admission service.
 *
 * The admission policy itself lives in `core.js`. This entry only probes the
 * public subagent API it needs: the old build hashed the host's subagent
 * package bytes, which turned every patch release into a manual edit and
 * reported an opaque `unsupported-source` instead of a named gap.
 */
import { foldSubagentDescriptor, SubagentError } from '@deepseek-ai/dsh-subagent'
import { apply as mount } from './core.js'
export { name, inject } from './core.js'

export function apply(ctx, config) {
  let sourceError
  if (typeof foldSubagentDescriptor !== 'function') sourceError = 'missing-host-contract:@deepseek-ai/dsh-subagent#foldSubagentDescriptor'
  else if (typeof SubagentError !== 'function') sourceError = 'missing-host-contract:@deepseek-ai/dsh-subagent#SubagentError'
  return mount(ctx, config, { foldDescriptor: foldSubagentDescriptor, SubagentError, sourceError })
}
