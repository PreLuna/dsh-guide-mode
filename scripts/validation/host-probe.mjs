/**
 * Read-only host probe for the 0.2.2 migration.
 *
 * Loaded into an isolated profile as a plugin. It inspects the public services
 * the guide packages depend on and writes one JSON report; it never mutates the
 * profile, the tools or the services (except a guarded write test that restores
 * the exact original value).
 */
import { writeFileSync } from 'node:fs'

export const name = 'guide-host-probe'
export const inject = ['subagents', 'agents', 'tools']

function read(ctx, key) {
  try {
    return ctx.get(key)
  } catch {
    return undefined
  }
}

function describe(service) {
  if (service === undefined || service === null) return { present: false }
  const own = Object.getOwnPropertyDescriptor(service, 'startActivation')
  const proto = Object.getPrototypeOf(service)
  const protoDescriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'startActivation') : undefined
  const summary = {
    present: true,
    prototype: proto?.constructor?.name ?? null,
    frozen: Object.isFrozen(service),
    sealed: Object.isSealed(service),
    extensible: Object.isExtensible(service),
    startActivation: typeof service.startActivation,
    waitForTreeWork: typeof service.waitForTreeWork,
    listDescendants: typeof service.listDescendants,
    namesOf: typeof service.namesOf,
    resolveName: typeof service.resolveName,
    rootOf: typeof service.rootOf,
    config: typeof service.config,
    maxActiveSubagents: typeof service.config?.maxActiveSubagents?.get === 'function'
      ? service.config.maxActiveSubagents.get() : null,
    ownDescriptor: own ? { writable: own.writable, configurable: own.configurable, accessor: own.get !== undefined } : null,
    protoDescriptor: protoDescriptor
      ? { writable: protoDescriptor.writable, configurable: protoDescriptor.configurable, accessor: protoDescriptor.get !== undefined }
      : null,
  }
  // Probe the exact write the admission service performs, then restore.
  const original = service.startActivation
  try {
    const replacement = function probeActivation() {}
    service.startActivation = replacement
    summary.write = service.startActivation === replacement ? 'accepted' : 'silently-ignored'
    service.startActivation = original
    summary.writeRestored = service.startActivation === original
  } catch (error) {
    summary.write = `threw:${String(error?.message ?? error)}`
    try { service.startActivation = original } catch {}
  }
  return summary
}

export function apply(ctx) {
  const out = process.env.GUIDE_PROBE_OUT
  if (typeof out !== 'string' || out === '') return
  const collect = async () => {
    const value = { at: new Date().toISOString(), subagents: describe(read(ctx, 'subagents')) }
    for (const key of ['guidePanelCompatibility', 'guideGoalAdapter', 'guideSettlementShield', 'guideSidebarHost']) {
      try { value[key] = read(ctx, key)?.getState?.() ?? null } catch (error) { value[key] = { error: String(error?.message ?? error) } }
    }
    const admission = read(ctx, 'guideAdmission')
    try { value.guideAdmission = admission === undefined ? null : { bind: typeof admission.bind, policy: admission.policy } } catch {}
    try { value.admissionState = typeof admission?.state === 'function' ? await admission.state({}) : null } catch (error) {
      value.admissionState = { error: String(error?.message ?? error) }
    }
    try { writeFileSync(out, `${JSON.stringify(value, null, 2)}\n`) } catch {}
  }
  const run = () => { void collect().catch(() => {}) }
  // Run right away and once more after the host settles.
  setTimeout(run, 300)
  setTimeout(run, 3000)
}
