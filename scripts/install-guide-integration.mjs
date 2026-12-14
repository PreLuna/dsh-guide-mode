/** Explicit local pilot installation using DSH's official profile lock and pnpm runner. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { officialRuntime } from '../guide-manager/helper/apply-install.mjs'
import { PROFILE_FILES, cacheArtifact, profileSnapshot } from '../guide-manager/install.js'

const [profileArg, packageArg, outputArg, mode = 'install'] = process.argv.slice(2)
if (!profileArg || !packageArg || !outputArg) throw new Error('profile, preset tgz, output required; launch with installed Electron and --expose-internals')
const profile = resolve(profileArg), artifact = resolve(packageArg), output = resolve(outputArg)
mkdirSync(output, { recursive: true })
const resultPath = join(output, 'result.json')
const save = value => writeFileSync(resultPath, JSON.stringify(value, null, 2) + '\n')
const runtime = await officialRuntime()
const context = { dir: profile, profile: profile.split(/[\\/]/).at(-1), cwd: profile,
  installAnchor: join(dirname(process.execPath), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json') }
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
try {
  if (mode === 'isolated') {
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'dsh-profile-guide-integration-test', private: true,
      dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }, null, 2))
  }
  const receipt = await runtime.withLock(join(profile, 'package.json'), async () => {
    for (const name of ['pending.json', 'install-pending.json', 'package-pending.json', 'maintenance-pending.json', 'migration-pending.json']) {
      if (existsSync(join(profile, '.guide-manager', name))) throw new Error(`Existing operation: ${name}`)
    }
    const before = Object.fromEntries(PROFILE_FILES.map(name => [name, existsSync(join(profile, name)) ? readFileSync(join(profile, name)) : null]))
    const oldManifest = JSON.parse(before['package.json'])
    const backup = join(output, 'before')
    if (existsSync(backup)) throw new Error('Preserve the previous operation; choose another output directory')
    mkdirSync(backup)
    for (const [name, bytes] of Object.entries(before)) if (bytes) writeFileSync(join(backup, name), bytes)
    const previousPreset = join(profile, 'node_modules/@local/dsh-guide-preset')
    if (existsSync(previousPreset)) cpSync(previousPreset, join(backup, 'installed-guide-preset'), { recursive: true, dereference: true })
    save({ status: 'installing', profile, backup, before: profileSnapshot(profile) })
    try {
      const sha256 = hash(readFileSync(artifact))
      const cached = cacheArtifact(profile, { file: artifact, sha256 })
      const result = await runtime.run(context, ['add', cached, 'dsh-bmad-method@0.2.6', '--save-exact', '--config.auto-install-peers=false', '--ignore-scripts', '--prefer-offline'])
      writeFileSync(join(output, 'pnpm-result.json'), JSON.stringify(result, null, 2))
      if (result.exitCode !== 0 || result.timedOut) throw new Error(`Official pnpm failed: ${result.logPath ?? result.output}`)
      const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
      for (const [name, spec] of Object.entries(oldManifest.dependencies ?? {})) {
        if (name !== '@local/dsh-guide-preset' && name !== 'dsh-bmad-method' && manifest.dependencies[name] !== spec) throw new Error(`Unrelated dependency changed: ${name}`)
      }
      const bundles = manifest.dsh.profile.bundles
      for (const bundle of ['@local/dsh-guide-preset', 'dsh-bmad-method']) if (!bundles.includes(bundle)) bundles.push(bundle)
      await runtime.saveManifest(profile, manifest)
      const preset = JSON.parse(readFileSync(join(previousPreset, 'package.json'), 'utf8'))
      const bmad = JSON.parse(readFileSync(join(profile, 'node_modules/dsh-bmad-method/package.json'), 'utf8'))
      if (preset.version !== JSON.parse(readFileSync(new URL('../guide-preset/package.json', import.meta.url), 'utf8')).version || bmad.version !== '0.2.6') throw new Error('Installed version mismatch')
      runtime.checkManifest(preset)
      const outcome = { status: 'installed-awaiting-restart', profile, backup, preset: preset.version, bmad: bmad.version,
        openspec: '2.2.0', artifactSha256: sha256, before: Object.fromEntries(PROFILE_FILES.map(name => [name, before[name] ? hash(before[name]) : null])),
        after: profileSnapshot(profile), published: false, source: 'local reviewed workspace snapshot; not a release commit' }
      save(outcome)
      return outcome
    } catch (error) {
      for (const [name, bytes] of Object.entries(before)) {
        const target = join(profile, name)
        if (bytes) writeFileSync(target, bytes)
        else if (existsSync(target)) unlinkSync(target)
      }
      const repair = await runtime.run(context, ['install', '--frozen-lockfile', '--config.auto-install-peers=false', '--ignore-scripts'])
      save({ status: repair.exitCode === 0 && !repair.timedOut ? 'failed-restored' : 'recovery-required', profile, backup, error: error.message, repair })
      throw error
    }
  })
  console.log(JSON.stringify(receipt))
} catch (error) {
  if (!existsSync(resultPath)) save({ status: 'failed-before-mutation', error: String(error.stack ?? error), profile })
  throw error
}
