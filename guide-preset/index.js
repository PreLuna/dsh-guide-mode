/**
 * Guidance mode adapter (preset-scoped).
 *
 * Mounted by `cordis.patch.yml` inside the `guide` preset's plugin list, so
 * `ctx` is the guide preset scope: the four tools and the state block are not
 * visible to other presets. The pure core lives in `./engine` (a checked copy
 * of `guide-engine/core`); this file and `store.js` are the only places that
 * touch DSH services.
 */

import { resolveGuideConfig } from './config.js'
import { createStateCache, registerStateBlock } from './state-block.js'
import { createStore } from './store.js'
import { createBriefTool } from './tools/guide-brief.js'
import { createNextTool } from './tools/guide-next.js'
import { createPrepareTool } from './tools/guide-prepare.js'
import { createUpdateTool } from './tools/guide-update.js'

export const name = 'guide-engine'

/** Hard dependencies; the guide preset composition provides all four. */
export const inject = ['tools', 'systemPrompt', 'fs', 'skills']

export function apply(ctx, config) {
  const resolved = resolveGuideConfig(config)
  const store = createStore(ctx, resolved)
  const cache = createStateCache()
  const deps = { ctx, config: resolved, store, cache }

  registerStateBlock(ctx, deps)

  const tools = [
    createBriefTool(deps),
    createNextTool(deps),
    createPrepareTool(deps),
    createUpdateTool(deps),
  ]
  for (const tool of tools) ctx.tools.register(tool)

  ctx.logger?.debug?.(`guide engine mounted: ${tools.length} tools + state block (${resolved.statePath})`)
}
