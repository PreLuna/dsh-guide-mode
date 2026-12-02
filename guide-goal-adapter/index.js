import * as originalDriver from '@deepseek-ai/dsh-goal-round-driver'
import { foldSubagentDescriptor } from '@deepseek-ai/dsh-subagent'
import { createAdapter } from './core.js'

// Public API only: no host source bytes are hashed.
const adapter = createAdapter(originalDriver, { foldDescriptor: foldSubagentDescriptor })
export const name = adapter.name
export const inject = adapter.inject
export const apply = adapter.apply
