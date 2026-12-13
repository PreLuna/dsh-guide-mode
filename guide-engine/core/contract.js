/** Version 2 project contract. Pure; historical data never acquires new authority. */
export const CURRENT_SCHEMA = 2
export const CRITERION_METHODS = ['test', 'user', 'review']
export const CHANGE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const nonempty = value => typeof value === 'string' && value.trim() !== ''

export function criterionCheckKey(check) {
  if (!check) return null
  return check.kind === 'node-test' ? `node-test:${check.path?.replaceAll('\\', '/')}`
    : check.kind === 'npm-test' ? `npm-test:${check.script ?? 'test'}` : null
}

export function validateContractItem(item, path, errors) {
  const fail = (field, message) => errors.push({ path: `${path}.${field}`, message, code: 'GUIDE_CONTRACT_INVALID' })
  if (item.acceptanceCriteria !== undefined) {
    if (!Array.isArray(item.acceptanceCriteria)) fail('acceptanceCriteria', 'must be an array')
    else {
      const ids = new Set()
      for (const criterion of item.acceptanceCriteria) {
        if (!criterion || !nonempty(criterion.id) || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(criterion.id) || ids.has(criterion.id)) fail('acceptanceCriteria', 'criterion ids must be stable and unique')
        ids.add(criterion?.id)
        if (!nonempty(criterion?.text) || !CRITERION_METHODS.includes(criterion?.method)) fail('acceptanceCriteria', 'each criterion needs text and method test/user/review')
        if (criterion?.required !== undefined && typeof criterion.required !== 'boolean') fail('acceptanceCriteria', 'required must be boolean')
        if (criterion?.method === 'test') {
          const check = criterion.check
          if (!check || !['node-test', 'npm-test'].includes(check.kind)) fail('acceptanceCriteria', 'test criteria need an executable check')
          else if (check.kind === 'node-test' && (!nonempty(check.path) || !/\.(?:test|spec)\.[cm]?js$/.test(check.path))) fail('acceptanceCriteria', 'node-test needs a test file')
          else if (check.kind === 'npm-test' && !/^test(?::[a-zA-Z0-9_-]+)?$/.test(check.script ?? 'test')) fail('acceptanceCriteria', 'unsupported npm test script')
        } else if (criterion?.check !== undefined) fail('acceptanceCriteria', 'manual criteria do not accept an executable check')
      }
    }
  }
  if (item.changeRefs !== undefined && (!Array.isArray(item.changeRefs) || item.changeRefs.some(value => !CHANGE_NAME.test(value)))) fail('changeRefs', 'must contain OpenSpec change names')
  if (item.evidenceEpoch !== undefined && (!Number.isSafeInteger(item.evidenceEpoch) || item.evidenceEpoch < 0)) fail('evidenceEpoch', 'must be a nonnegative integer')
  if (item.scopeRevision !== undefined && (!Number.isSafeInteger(item.scopeRevision) || item.scopeRevision < 0)) fail('scopeRevision', 'must be a nonnegative integer')
}

export function migrateProject(state) {
  const next = structuredClone(state)
  if (next.schema === CURRENT_SCHEMA) return next
  if (next.schema !== 1) throw new Error('GUIDE_SCHEMA_UNSUPPORTED: unsupported project schema')
  next.schema = CURRENT_SCHEMA
  next.next = null
  for (const item of next.workItems) {
    delete item.authorization
    item.acceptanceCriteria ??= []
    item.changeRefs ??= []
    item.evidenceEpoch ??= 0
    item.scopeRevision ??= 0
    // Preserve old conclusions, visibly tagged; they are not v2 receipts.
    if (item.verification.status !== 'none') item.verification.legacy = true
  }
  return next
}

export function persistedProject(state) {
  const next = structuredClone(state)
  if (next.schema === CURRENT_SCHEMA) {
    next.next = null // reserved compatibility field; recommendations are computed.
    for (const item of next.workItems) delete item.authorization
  }
  return next
}

/** Every required criterion needs a matching, current, independently issued receipt. */
export function evaluateAcceptance(item, receipts) {
  const criteria = item.acceptanceCriteria ?? []
  if (!criteria.length || !criteria.some(c => c.required !== false)) return { passed: false, reason: 'needs-criteria', criteria: [] }
  const results = criteria.map(criterion => {
    const receipt = receipts.findLast(candidate => !candidate.invalidatedBy
      && (candidate.evidenceEpoch ?? 0) === (item.evidenceEpoch ?? 0)
      && candidate.criterionIds?.includes(criterion.id)
      && (criterion.method === 'test'
        ? candidate.kind === 'command' && candidate.checkKey === criterionCheckKey(criterion.check)
        : candidate.kind === 'confirmation'))
    return { id: criterion.id, text: criterion.text, method: criterion.method, required: criterion.required !== false,
      status: receipt?.ok ? 'passed' : receipt ? receipt.outcome && receipt.outcome !== 'failed' ? 'incomplete' : 'failed' : 'missing', receiptId: receipt?.id ?? null }
  })
  return { passed: results.every(result => !result.required || result.status === 'passed'), criteria: results }
}
