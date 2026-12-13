/** Exercise the real root Loader -> client registry -> served browser bundle chain. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const [profileArg, outputArg] = process.argv.slice(2)
const profileDir = resolve(profileArg), output = resolve(outputArg)
mkdirSync(output, { recursive: true })
const host = join(dirname(process.execPath), 'resources/app.asar/dsh')
const load = name => import(pathToFileURL(join(host, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href)
const { Context } = await load('cordis')
const { default: Loader } = await load('cordis-plugin-loader')
const { ClientModuleRegistry } = await load('dsh-client-modules')
const boot = await load('dsh-app-boot')
const root = new Context()
try {
  const installAnchor = join(host, 'node_modules/@deepseek-ai/dsh/package.json')
  const profile = boot.loadProfileDirectory('dsh', profileDir, installAnchor)
  const resolution = await boot.createRuntimeResolution({ installAnchor, profile, home: dirname(dirname(profileDir)) })
  await root.plugin(boot.PluginPackages, { resolution })
  await root.plugin(Loader, { baseUrl: pathToFileURL(join(profileDir, 'package.json')).href })
  await root.plugin(ClientModuleRegistry)
  assert(!root.clientModules.graph().entries.some(entry => entry.id === '@local/dsh-guide-preset'))
  const patch = boot.loadOverlayPatches('dsh', join(profileDir, 'node_modules/@local/dsh-guide-preset/cordis.patch.yml'))
  const rows = patch.flatMap(part => part.insert ?? [])
  const feedback = rows.find(row => row.id === 'guide-command-feedback')
  assert(feedback, 'client feedback requires a real root Loader entry, not only package metadata')
  const preset = rows.find(row => row.id === 'preset-guide')
  assert.equal(preset.config.plugins.find(row => row.id === 'guide-engine').name, '@local/dsh-guide-preset/engine')
  await root.loader.root.update([feedback])
  await root.loader.await()
  await new Promise(resolve => queueMicrotask(resolve))
  const entry = root.clientModules.graph().entries.find(entry => entry.id === '@local/dsh-guide-preset')
  assert(entry)
  const bundle = await root.clientModules.fetchBundle({ method: 'GET', url: entry.url })
  assert.equal(bundle.status, 200)
  const source = await bundle.text()
  assert(source.includes('guide-command-history'))
  let client, definition
  new Function('window', source)({ __ModuleLoader__: { load({ factory }) { client = factory(name => {
    assert.equal(name, 'react'); return { createElement() {} }
  }) } } })
  client.apply({ uiConversation: { events: { register(value) { definition = value } } },
    slots: { inject(_name, register) { register() }, register() {} } })
  assert.equal(definition.kind, 'guide-command-history')
  assert.equal(root.get('tools'), undefined, 'root UI seat must not install agent tools')
  assert.equal(root.get('commands'), undefined, 'root UI seat must not install authorization commands')
  const result = { status: 'passed', nativeRootLoader: true, missingBeforeRootMount: true,
    presentInActualClientGraph: true, servedBundleExecuted: true, feedbackRegistered: true,
    agentServicesAbsentAtRoot: true, engineStillPresetScoped: true, modelCalls: 0,
    package: JSON.parse(readFileSync(join(profileDir, 'node_modules/@local/dsh-guide-preset/package.json'))).version }
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2) + '\n')
} catch (error) {
  writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'failed', error: String(error.stack ?? error) }, null, 2) + '\n')
  throw error
} finally { await root.fiber.dispose() }
