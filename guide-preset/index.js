/**
 * Guidance mode adapter (preset-scoped).
 *
 * Mounted by `cordis.patch.yml` inside the `guide` preset's plugin list, so
 * `ctx` is the guide preset scope: the twelve tools and the state block are not
 * visible to other presets. The pure core lives in `./engine` (a checked copy
 * of `guide-engine/core`); adapter modules use the declared DSH services.
 */

import { resolveGuideConfig } from './config.js'
import { createStateCache, registerStateBlock } from './state-block.js'
import { createStore } from './store.js'
import { createBriefTool } from './tools/guide-brief.js'
import { createNextTool } from './tools/guide-next.js'
import { createPrepareTool } from './tools/guide-prepare.js'
import { createUpdateTool } from './tools/guide-update.js'
import { createRuntime } from './runtime.js'
import { registerGuideGuard } from './guard.js'
import { registerGuideCommand, registerComposerCommand } from './commands.js'
import { createOpenSpecTool } from './tools/guide-openspec.js'
import { createCheckTool } from './tools/guide-check.js'
import { createVerifyTool } from './tools/guide-verify.js'
import { createControlTool } from './tools/guide-control.js'
import { createProbeTool } from './tools/guide-probe.js'
import { createAskTool } from './tools/guide-ask.js'
import { createProposeTool } from './tools/guide-propose.js'
import { createModeTool } from './tools/guide-mode.js'
import { createRepoTool } from './tools/guide-repo.js'
import { createReceiptReader } from './receipts.js'

export const name = 'guide-engine'

/** Hard dependencies provided by the guide preset and host composition. */
export const inject = ['tools', 'systemPrompt', 'fs', 'skills', 'commands', 'sessionProjections', 'shell', 'shellEnv']

export function apply(ctx, config) {
  return mountGuide(ctx, config)
}

/** Dependency injection for adapter tests; the host entry always uses native services. */
export function mountGuide(ctx, config, services = {}) {
  const resolved = resolveGuideConfig(config)
  const store = createStore(ctx, resolved)
  const cache = createStateCache()
  const runtime = services.runtime ?? createRuntime(ctx, resolved, services.appendRecord)
  const deps = { ctx, config: resolved, store, cache, runtime, createUserMessage: services.createUserMessage }
  deps.readReceipt = createReceiptReader({ ...deps, readSession: services.readSession })

  registerStateBlock(ctx, deps)
  registerGuideGuard(ctx, deps)
  registerGuideCommand(ctx, deps)
  registerComposerCommand(ctx, { createUserMessage: deps.createUserMessage, store, cache })

  const tools = [
    createBriefTool(deps),
    createNextTool(deps),
    createPrepareTool(deps),
    createUpdateTool(deps),
    createOpenSpecTool(deps),
    createCheckTool(deps),
    createVerifyTool(deps),
    createControlTool(deps),
    createProbeTool(deps),
    createAskTool(deps),
    createProposeTool(deps),
    createModeTool(deps),
    createRepoTool(deps),
  ]
  for (const tool of tools) ctx.tools.register(tool)

  ctx.logger?.debug?.(`guide engine mounted: ${tools.length} tools + state block (${resolved.statePath})`)
  return deps
}
