/**
 * Optional guidance section in the right sidebar.
 *
 * The reviewed build patched the third-party `dsh-better-sidebar` tab
 * descriptor and verified its client bytes against a pinned hash. Route B stops
 * touching third-party tabs: the guidance panel registers its own
 * `sidebarRightTabs` entry, so this adapter is no longer needed for the primary
 * surface and is not injected as client code.
 *
 * What remains is a read-only capability report. It probes the public
 * `sidebarRightTabs.register` seam and stays `unsupported` when that seam is not
 * reachable from the Host. A degraded sidebar must never affect the panel.
 */

export const name = 'guide-sidebar-adapter'

/** The public seam an optional section would use. */
export const PROBE = 'sidebarRightTabs.register'

function read(ctx, key) {
  try {
    return ctx.get(key)
  } catch {
    return undefined
  }
}

export function apply(ctx) {
  function readState() {
    const tabs = read(ctx, 'sidebarRightTabs')
    const supported = typeof tabs?.register === 'function'
    let betterSidebar = null
    try {
      betterSidebar = read(ctx, 'pluginPackages')?.packageOf?.('dsh-better-sidebar')?.version ?? null
    } catch {
      betterSidebar = null
    }
    return {
      supported,
      reason: supported ? null : 'optional-section-injection-unavailable',
      probe: PROBE,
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
