import { randomUUID } from 'node:crypto'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineTool } from '../define-tool.js'
import { digest, taskDigest } from '../runtime.js'
import { criterionCheckKey } from '../engine/index.js'
import { nodeExecutable, runProgram, safeFile, workspaceDigest } from '../integrations.js'
import { rememberState } from '../state-block.js'
import { checkOutcome } from './check-outcome.js'
import { readCurrentStatus, renderCurrentStatus, renderEffects } from '../status-report.js'

const FILE_CHECK_LIMIT = 2 * 1024 * 1024
// Obvious secret material. This is a name denylist, not a content scanner:
// it refuses before readFileSync instead of reading first and redacting later.
const SENSITIVE_BASENAME_PATTERNS = Object.freeze([
  /^\.env(?:$|\.)/i,
  /^id_(?:rsa|ed25519)(?:[._-]|$)/i,
  /\.(?:pem|key|p12|pfx|kdbx)$/i,
])
const SENSITIVE_PATH_PATTERNS = Object.freeze([/credential/i, /secret/i])

/** @returns {string|null} a short reason when the path looks like an obvious secret file. */
export function sensitiveFileReason(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const normalized = raw.replaceAll('\\', '/')
  const base = normalized.split('/').filter(Boolean).at(-1) ?? normalized
  if (SENSITIVE_BASENAME_PATTERNS.some(pattern => pattern.test(base))) return `文件名 ${base}`
  if (SENSITIVE_PATH_PATTERNS.some(pattern => pattern.test(normalized))) return `路径 ${normalized}`
  return null
}

export function createCheckTool({ ctx, config, store, cache, runtime }) {
  const running = new WeakSet()
  const suspend = (exec, lastCheck) => runtime.record(exec, state => ({ ...state, phase: 'aligning', mode: 'discuss',
    paused: true, grant: null, reason: `GUIDE_CHECK_${lastCheck.outcome.toUpperCase().replaceAll('-', '_')}: ${lastCheck.reason}`,
    lastCheck, receipts: state.receipts.map(receipt => receipt.workItemId === lastCheck.workItemId && receipt.ok
      ? { ...receipt, invalidatedBy: lastCheck.receiptId ?? 'check-recording-error' } : receipt) }))
  return defineTool({ name: 'guide_check', description: '真实读文件或执行已绑定的 node/npm 验收测试，自动追加会话回执；授权内的核查还会写入项目证据索引。返回实际写入 effects 和最新 currentState，不能声称整个工具只读。超时/取消/执行异常不计功能失败，但暂停重试且不能用于通过。成功不清零失败预算。',
    parameters: { kind: { type: 'string', enum: ['file', 'node-test', 'npm-test'], required: true }, workItemId: { type: 'string', required: true }, path: { type: 'string' }, script: { type: 'string' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: [value.message ?? `核查 ${value.ok ? '成功' : value.status}：${value.receipt?.id}`,
        value.requestedTimeoutMs !== undefined ? `请求时限 ${value.requestedTimeoutMs}ms；宿主生效 ${value.timeoutMs ?? '未启动'}ms；耗时 ${value.elapsedMs}ms` : '',
        renderEffects(value.effects), renderCurrentStatus(value.currentState),
        value.stdout ?? value.content ?? '', value.stderr ?? ''].filter(Boolean).join('\n') }] },
    async execute(args, exec) {
      const session = exec.agent.session
      let locked = false, started = false, result
      const effects = { projectWrite: 'not-attempted', runtimeWrite: 'not-recorded' }
      const finish = async value => ({ ...value, effects, currentState: await readCurrentStatus({ store, cache, runtime, config }, exec, args.workItemId) })
      try {
        if (!['file', 'node-test', 'npm-test'].includes(args.kind) || Object.keys(args).some(key => !['kind', 'workItemId', 'path', 'script'].includes(key))) throw new Error('GUIDE_CONTRACT_CHANGED: 仅支持 file/node-test/npm-test；测试时限不能由模型参数设置')
        const record = await store.read(exec)
        if (!record.exists) throw new Error('请用户先建立项目简报')
        const item = record.state.workItems.find(entry => entry.id === args.workItemId)
        const basis = taskDigest(record.state, args.workItemId), cwd = record.cwd
        cache.set(session, record.state)
        let proof, reason, latest
        if (args.kind === 'file') {
          const sensitive = sensitiveFileReason(args.path)
          if (sensitive) throw new Error(`GUIDE_SENSITIVE_FILE: ${sensitive} 命中敏感文件清单；为避免读取或外带密钥/凭据，本工具直接拒绝。请改用脱敏副本或在工具外人工核对`)
          const target = safeFile(cwd, args.path)
          if (statSync(target).size > FILE_CHECK_LIMIT) throw new Error('文件超过 2 MiB 上限')
          const bytes = readFileSync(target)
          proof = { kind: 'file', ref: args.path, hash: digest(bytes), ok: true, criterionIds: [] }
          result = { content: bytes.toString('utf8').slice(0, 12000) }
        } else {
          const authority = runtime.requireMode(exec, record.state, item.id, 'verify')
          if (running.has(session)) throw new Error('GUIDE_CHECK_RUNNING: 本会话已有测试正在执行；先等待原检查结束')
          const checkKey = criterionCheckKey(args)
          const criterionIds = (item.acceptanceCriteria ?? []).filter(criterion => criterion.method === 'test' && criterionCheckKey(criterion.check) === checkKey).map(criterion => criterion.id)
          if (!criterionIds.length) throw new Error('GUIDE_CHECK_UNBOUND: 此测试没有绑定验收条目；先明确标准，再请用户重新授权')
          const before = workspaceDigest(cwd)
          let argv
          if (args.kind === 'node-test') {
            if (!args.path || !/\.(?:test|spec)\.[cm]?js$/.test(args.path)) throw new Error('需要实际 test/spec 文件')
            argv = ['--test', safeFile(cwd, args.path)]
          } else {
            const script = args.script ?? 'test'
            if (!/^test(?::[a-zA-Z0-9_-]+)?$/.test(script)) throw new Error('仅支持 test 或 test:xxx')
            const manifest = JSON.parse(readFileSync(safeFile(cwd, 'package.json'), 'utf8'))
            if (!manifest.scripts?.[script] || /no test specified|echo\s+.*test.*&&\s*exit\s+0/i.test(manifest.scripts[script])) throw new Error('没有实际测试脚本')
            const npm = [join(dirname(nodeExecutable()), 'node_modules/npm/bin/npm-cli.js'), join(dirname(process.execPath), 'resources/runtime/primary-runtime/dependencies/npm/bin/npm-cli.js'), join(dirname(process.execPath), 'resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.cjs'), process.env.npm_execpath].find(path => path && existsSync(path))
            if (!npm) throw new Error('缺少宿主包管理器，请用 node-test')
            argv = [npm, 'run', script]
          }
          running.add(session); locked = true
          effects.runtimeWrite = 'unconfirmed'
          await runtime.record(exec, state => ({ ...state, phase: 'executing' }))
          effects.runtimeWrite = 'recorded'
          started = true
          result = await runProgram(ctx, exec, nodeExecutable(), argv, {}, { timeoutMs: config.testTimeoutMs, captureFailure: true })
          latest = await store.read(exec)
          let after, changed = false
          try { after = workspaceDigest(cwd); changed = before !== after }
          catch (error) { changed = true; result.snapshotError = error.message }
          // Authority may be a user grant or a standing verify/execute
          // delegation; compare the facts that existed when the test started.
          const currentRun = runtime.stateFor(session)
          let authorityChanged = currentRun.grant?.source !== authority.grant?.source
            || currentRun.delegation?.at !== authority.delegation?.at
            || !latest.exists || taskDigest(latest.state, item.id) !== basis
            || (latest.state.workItems.find(entry => entry.id === item.id).evidenceEpoch ?? 0) !== (item.evidenceEpoch ?? 0)
          try { runtime.requireMode(exec, latest.state, item.id, 'verify') } catch { authorityChanged = true }
          const classified = checkOutcome(result, { changed, authorityChanged, empty: args.kind === 'node-test' && !result.stdout.trim() })
          reason = classified.reason
          proof = { kind: 'command', ref: checkKey, checkKey, criterionIds, snapshot: after ?? null,
            hash: digest(result), changedDuringCheck: changed, outcome: classified.outcome, ok: classified.outcome === 'passed' }
        }
        latest ??= await store.read(exec)
        if (args.kind === 'file' && taskDigest(latest.state, item.id) !== basis) throw new Error('GUIDE_EVIDENCE_STALE: 核查期间标准变化，结果不能用于验收')
        const epoch = latest.state.workItems.find(entry => entry.id === item.id).evidenceEpoch ?? 0
        const receipt = { ...proof, id: `check:${randomUUID()}`, issuer: 'guide-v2', sessionId: session.header.id,
          workItemId: item.id, taskDigest: basis, evidenceEpoch: epoch + (proof.ok ? 0 : 1), at: new Date().toISOString(),
          ...(args.kind === 'file' ? {} : { reason, requestedTimeoutMs: result.requestedTimeoutMs, timeoutMs: result.timeoutMs,
            elapsedMs: result.elapsedMs, cleanupConfirmed: result.cleanupConfirmed }) }
        const run = runtime.stateFor(session)
        if (args.kind !== 'file' || run.mode !== 'discuss' && run.grant?.workItemId === item.id) {
          // A started attempt records its non-passing outcome even if cancellation revoked its grant.
          if (args.kind === 'file') runtime.requireMode(exec, latest.state, item.id, 'plan')
          effects.projectWrite = 'unconfirmed'
          const updated = await store.update(exec, { action: 'record_check', expectedVersion: latest.state.version,
            payload: { id: item.id, ok: proof.ok, ...(proof.outcome ? { outcome: proof.outcome } : {}),
              evidence: { kind: proof.kind, ref: receipt.id, hash: proof.hash, at: receipt.at,
                sessionId: receipt.sessionId, criterionIds: receipt.criterionIds, evidenceEpoch: receipt.evidenceEpoch,
                note: reason ? `${proof.ref}；${reason}` : proof.ref } } })
          rememberState(cache, exec, updated.state)
          Object.assign(effects, { projectWrite: 'recorded', projectVersion: updated.state.version })
        }
        const incomplete = proof.outcome && !['passed', 'failed'].includes(proof.outcome)
        const lastCheck = args.kind === 'file' ? undefined : { workItemId: item.id, receiptId: receipt.id, outcome: proof.outcome,
          reason, requestedTimeoutMs: result.requestedTimeoutMs, timeoutMs: result.timeoutMs, elapsedMs: result.elapsedMs, cleanupConfirmed: result.cleanupConfirmed }
        effects.runtimeWrite = 'unconfirmed'
        await runtime.record(exec, state => ({ ...state, phase: incomplete ? 'aligning' : 'checking',
          ...(incomplete ? { mode: 'discuss', paused: true, grant: null, reason: `GUIDE_CHECK_${proof.outcome.toUpperCase().replaceAll('-', '_')}: ${reason}` } : {}),
          ...(lastCheck ? { lastCheck } : {}), receipts: [...state.receipts.slice(-63).map(previous =>
            !receipt.ok && previous.workItemId === item.id ? { ...previous, invalidatedBy: receipt.id } : previous), receipt],
          failures: proof.outcome === 'failed' ? { ...state.failures, [item.id]: (state.failures[item.id] ?? 0) + 1 } : state.failures }))
        effects.runtimeWrite = 'recorded'
        return await finish({ ok: receipt.ok, status: receipt.ok ? 'checked' : proof.outcome ?? 'failed', receipt, ...result,
          ...(incomplete ? { retryRequiresUser: true, message: `${reason}。本次没有取得通过证据，不计功能失败；已暂停执行。请核对日志、时限或环境后，由用户重新授权继续。` } : {}) })
      } catch (error) {
        if (started) {
          effects.runtimeWrite = 'unconfirmed'
          try { await suspend(exec, { workItemId: args.workItemId, outcome: 'execution-error', reason: `检查执行或记录失败：${error.message}`,
            cleanupConfirmed: result?.cleanupConfirmed ?? true }); effects.runtimeWrite = 'recorded' }
          catch (pauseError) { return await finish({ ok: false, status: 'rejected', message: `${error.message}；暂停记录失败：${pauseError.message}` }) }
        }
        return await finish({ ...(started ? result : {}), ok: false, status: 'rejected', message: error.message })
      } finally { if (locked) running.delete(session) }
    },
  })
}
