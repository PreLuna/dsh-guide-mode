/* Host probe: the client takeover is possible only when better-sidebar is
 * installed. The probe reads the package inventory first and the profile
 * manifest as a fallback, and never touches the running client. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, CLIENT_TAKEOVER, PROBE } from '../index.js'

function boot(services = {}) {
  const provided = new Map()
  const ctx = {
    get: name => services[name],
    provide: (name, value) => { provided.set(name, value) },
    // The webServer registration is exercised on a real Host; this test only
    // reads the capability state.
    inject: () => ({ dispose() {} }),
  }
  apply(ctx)
  return provided.get('guideSidebarHost')
}

test('without better-sidebar the probe reports unsupported', () => {
  const state = boot().getState()
  assert.equal(state.supported, false)
  assert.equal(state.reason, 'better-sidebar-unavailable')
  assert.equal(state.probe, PROBE)
  assert.equal(state.clientTakeover, CLIENT_TAKEOVER)
  assert.equal(state.betterSidebar, null)
})

test('the package inventory supplies the installed version', () => {
  const host = boot({ pluginPackages: { packageOf: name => (name === 'dsh-better-sidebar' ? { version: '0.33.0' } : undefined) } })
  const state = host.getState()
  assert.equal(state.supported, true)
  assert.equal(state.reason, null)
  assert.equal(state.betterSidebar, '0.33.0')
})

test('the profile manifest is the fallback when the inventory cannot answer', () => {
  const profile = mkdtempSync(join(tmpdir(), 'guide-sidebar-host-'))
  try {
    const dir = join(profile, 'node_modules', 'dsh-better-sidebar')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dsh-better-sidebar', version: '0.33.0' }))
    const host = boot({ profileContext: { dir: profile } })
    const state = host.getState()
    assert.equal(state.supported, true)
    assert.equal(state.betterSidebar, '0.33.0')
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
