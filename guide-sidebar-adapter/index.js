/**
 * Host half of the optional better-sidebar task-page adapter.
 *
 * The panel registers its own `sidebarRightTabs` entry, so the primary
 * guidance surface does not depend on this package. The client half takes over
 * better-sidebar's `subagent` task tab and publishes `guideSidebarAdapter` for
 * the panel; this half keeps the read-only capability report. It reports
 * whether the better-sidebar package is installed, which is the precondition
 * for the client takeover. A degraded sidebar must never affect the panel.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const name = 'guide-sidebar-adapter'

/** The client seam an optional task-page section uses. */
export const PROBE = 'betterSidebar.getTab'
export const CLIENT_TAKEOVER = 'subagent-descriptor'

function read(ctx, key) {
  try {
    return ctx.get(key)
  } catch {
    return undefined
  }
}

/** The installed better-sidebar version, or null when the package is absent. */
function betterSidebarVersion(ctx) {
  try {
    const version = read(ctx, 'pluginPackages')?.packageOf?.('dsh-better-sidebar')?.version
    if (typeof version === 'string' && version !== '') return version
  } catch {
    // Fall through to the profile manifest.
  }
  try {
    const dir = read(ctx, 'profileContext')?.dir
    if (typeof dir === 'string') {
      const manifest = JSON.parse(readFileSync(join(dir, 'node_modules', 'dsh-better-sidebar', 'package.json'), 'utf8'))
      if (typeof manifest?.version === 'string' && manifest.version !== '') return manifest.version
    }
  } catch {
    // A profile without the package simply reports unsupported.
  }
  return null
}

export function apply(ctx) {
  function readState() {
    const betterSidebar = betterSidebarVersion(ctx)
    const supported = betterSidebar !== null
    return {
      supported,
      reason: supported ? null : 'better-sidebar-unavailable',
      probe: PROBE,
      clientTakeover: CLIENT_TAKEOVER,
      betterSidebar,
    }
  }
  ctx.provide('guideSidebarHost', { getState: readState })
  ctx.inject(['webServer'], host => {
    host.effect(() => host.webServer.register({
      kind: 'prefix',
      path: '/guide-sidebar/api',
      handler(req, res) {
        const rejection = host.get('connection')?.requestRejection(req)
        const valid = req.method === 'GET' && new URL(req.url, 'http://dsh.internal').pathname === '/guide-sidebar/api/state'
        res.writeHead(rejection ?? (valid ? 200 : 404), { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify(rejection ? { ok: false, error: 'forbidden' } : valid ? { ok: true, value: readState() } : { ok: false, error: 'not found' }))
      },
    }), 'guide-sidebar-adapter: compatibility state')
  })
}
