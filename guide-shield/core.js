/** Host-owned settlement protection. Panel/provider HMR does not own this fiber. */
import { createIdentity } from './identity.js'
import { createShield, createSettlementPredicate, probeAgentMethods } from './shield.js'

export const name = 'guide-settlement-shield'
export const inject = ['agents', 'sessions']

const service = (ctx, key) => {
  try { return ctx.get(key) } catch { return undefined }
}

export function apply(ctx, config = {}, foldDescriptor, proof = {supported:true}) {
  const missing=['agents','sessions'].filter(key=>typeof service(ctx,key)?.get!=='function')
  if (proof.supported!==true || typeof foldDescriptor !== 'function' || missing.length) {
    ctx.provide('guideSettlementShield',{shieldParent(){},rememberChild(){},getState:()=>({mode:'unsupported',reason:proof.reason??'missing-shield-contract',missing,inject:false,coreUpdate:'cold-restart'})})
    return
  }
  // The settlement methods are probed per parent at `shieldParent()`: a parent
  // Aggregate that lacks one is reported as `partial` with a warning, so the
  // state never claims coverage it does not have. This startup line only makes
  // the probe visible in the Host log when there is something to probe.
  try {
    const sampled = (service(ctx, 'agents')?.list?.() ?? []).map(probeAgentMethods)
    if (sampled.length > 0) {
      const missingMethods = [...new Set(sampled.flatMap(entry => entry.missing))]
      if (missingMethods.length > 0) ctx.logger?.warn?.(`guide-shield: parent Agents expose no ${missingMethods.join(',')}; settlement shielding stays partial`)
    } else {
      ctx.logger?.info?.('guide-shield: no live Agent to probe settlement methods')
    }
  } catch {
    // A listing failure is not a reason to refuse the shield; each parent is
    // probed again when it is wrapped.
  }
  const identity = createIdentity({
    sessions: { get: id => service(ctx, 'sessions')?.get?.(id) },
    agents: { get: id => service(ctx, 'agents')?.get?.(id) },
    sessionQuery: { observeSession: (id, options) => service(ctx, 'sessionQuery')?.observeSession?.(id, options) },
    foldDescriptor,
  })
  const shield = createShield({ isSettlement: createSettlementPredicate({ identity }), logger: ctx.logger,
    enabled: config.enabled !== false, inject: config.inject !== false })
  const childParents = new WeakMap()
  const agents = service(ctx, 'agents')
  const track = agent => {
    if (!agent || !identity.isGuideSession(agent.session)) return
    const parentId = agent.session.header.parentSession
    const parent = agents?.get?.(parentId)
    identity.remember(agent.id, parentId)
    if (parent) {
      childParents.set(agent, parent)
      shield.shieldParent(parent)
    }
  }
  const listeners = []
  ctx.effect(() => {
    listeners.push(ctx.on('agent/created', ({ agent }) => {
      identity.beginAgent(agent, agents?.get?.(agent?.session?.header?.parentSession))
      track(agent)
      for (const child of agents?.list?.() ?? []) if (child.session?.header?.parentSession === agent?.id) track(child)
    }))
    listeners.push(ctx.on('agent/disposed', payload => {
      const agent = payload?.agent ?? payload
      if (!agent) return
      identity.retainSettlement(agent, childParents.get(agent))
      identity.releaseParent(agent)
      shield.releaseParent(agent)
      identity.forget(agent.id)
    }))
    listeners.push(ctx.on('session/event', (session, event) => {
      if (event?.type !== 'subagent/descriptor' || session?.header?.origin !== 'subagent') return
      identity.invalidate(session)
      identity.forget(session.id)
      track(agents?.get?.(session.id))
    }))
    for (const agent of agents?.list?.() ?? []) track(agent)
    return () => {
      for (const dispose of listeners) {
        try { dispose?.() } catch { /* One host listener must not prevent retiring our wrappers. */ }
      }
      shield.restoreAll()
      identity.clear()
    }
  }, 'guide-shield: parent lifecycle and settlement ownership')
  ctx.provide('guideSettlementShield', {
    shieldParent: shield.shieldParent,
    rememberChild(id, parent) {
      identity.remember(id, parent?.id)
      shield.shieldParent(parent)
    },
    getState: () => ({...shield.getState(),identityRead:proof.identityRead??'snapshotEvents(inheritedEventCount); deprecated',coreUpdate:'cold-restart'}),
  })
}
