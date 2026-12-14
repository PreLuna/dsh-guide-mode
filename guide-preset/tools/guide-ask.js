import { defineTool } from '../define-tool.js'
import { digest, taskDigest } from '../runtime.js'
import { actionsSchema, prepareScope } from './checkpoint-scope.js'

/** Default options a checkpoint asks with; the caller may pass its own. */
export const CHECKPOINT_OPTIONS = Object.freeze([
  { id: 'continue', label: '继续', description: '在现有授权内继续' },
  { id: 'discuss', label: '先讨论', description: '切回只读讨论' },
])

function labelOf(options, choiceId) {
  return options.find(option => option.id === choiceId)?.label ?? choiceId
}

/**
 * W5-ASK: park one question on the panel bridge and return the user's answer
 * as data. This tool never creates authority; a checkpoint additionally
 * requires a live execute grant and can only revoke it (stop/discuss).
 */
export function createAskTool({ ctx, config, runtime, store }) {
  return defineTool({
    name: 'guide_ask',
    description: '向用户提出一个决策问题并等待回答（同一轮继续）。用于决策/事实缺口，或 execute 内的检查点；答案只是用户输入，不是授权。桥不可用时返回 unavailable，此时改为普通聊天提问并结束轮次。execution 检查点（kind=checkpoint）必须有当前工作项的 execute 授权。',
    parameters: {
      question: { type: 'string', required: true, description: '要问用户的单个问题' },
      options: { type: 'array', items: {
        type: 'object', additionalProperties: false, properties: {
          id: { type: 'string', required: true },
          label: { type: 'string', required: true },
          description: { type: 'string' },
        } } },
      allowCustom: { type: 'boolean', description: '是否允许“其他（自己写）”；默认 true' },
      customLabel: { type: 'string' },
      kind: { type: 'string', enum: ['decision', 'checkpoint'], description: 'checkpoint 需要 execute 授权' },
      actions: actionsSchema,
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { status: { type: 'string', required: true } } },
      render: (_args, value) => {
        if (value.status === 'answered') {
          const label = value.choiceLabel ?? value.choiceId
          return [{ type: 'text', text: label ? `用户回答：${label}` : `用户回答：${value.customText}` }]
        }
        if (value.status === 'timeout') return [{ type: 'text', text: value.revoked
          ? '用户未在时限内回答；检查点已自动暂停执行，重新开始需要用户授权。'
          : '用户未在时限内回答；不要推进有副作用的动作。' }]
        if (value.status === 'aborted') return [{ type: 'text', text: value.revoked
          ? '提问被中止；检查点已自动暂停执行。'
          : '提问被中止；不要推进有副作用的动作。' }]
        if (value.status === 'superseded') return [{ type: 'text', text: '问题被更新的一条替代；以新问题为准。' }]
        if (value.status === 'skipped') return [{ type: 'text', text: '用户跳过这个问题；继续当前讨论，不再追问，并且不要把跳过当授权。' }]
        if (value.status === 'paused') return [{ type: 'text', text: '用户选择暂停并说明：立即停止当前执行，不要调用任何工具；向用户说明原本要执行什么、为什么需要授权、风险/影响和下一步需要什么授权，然后等待下一条消息。' }]
        if (value.status === 'revocation-failed') return [{ type: 'text', text: value.message }]
        return [{ type: 'text', text: value.message ?? `提问状态：${value.status}` }]
      },
    },
    async execute(args, exec) {
      let record
      try {
        const run = runtime.stateFor(exec.agent.session)
        const delegated = args.kind === 'checkpoint' && run.delegation?.scope === 'execute'
        if (args.actions !== undefined && !delegated) {
          throw new Error('GUIDE_CHECKPOINT_ACTIONS: 只有委托执行的检查点支持 actions。普通执行不会限制每回合的操作清单')
        }
        let scope
        if (args.kind === 'checkpoint') {
          // A checkpoint needs live execute authority: either the user's
          // `/guide-mode execute` grant or a standing execute delegation. It can
          // only continue or revoke that authority, never create it.
          if (run.paused) {
            return { ok: false, status: 'rejected', message: 'GUIDE_CHECKPOINT_REQUIRES_EXECUTE: 当前已暂停；检查点不能恢复暂停的授权' }
          }
          if (run.mode !== 'execute') {
            return { ok: false, status: 'rejected', message: 'GUIDE_CHECKPOINT_REQUIRES_EXECUTE: 检查点只能在当前工作项的 execute 授权内使用；先向用户提案，不要直接执行' }
          }
          record = await store.read(exec)
          if (!record.exists) return { ok: false, status: 'rejected', message: 'GUIDE_STATE_MISSING: 没有项目简报，无法核对检查点范围' }
          const workItemId = run.grant?.workItemId ?? run.delegation?.workItemId ?? ''
          runtime.requireMode(exec, record.state, workItemId, 'execute')
          if (delegated) {
            // Never fall back to a previous approval while waiting for a
            // replacement, even if the bridge disappears or the user cancels.
            if (run.checkpoint) await runtime.record(exec, state => ({ ...state, checkpoint: null }))
            scope = prepareScope(exec.agent.session.header.cwd, workItemId, args.question, args.actions)
          }
        }
        const service = typeof ctx?.get === 'function' ? ctx.get('guidePanelQuestions') : undefined
        if (service === undefined || typeof service.ask !== 'function'
          || (typeof service.enabled === 'function' && service.enabled() !== true)) {
          return {
            ok: false,
            status: 'unavailable',
            message: args.kind === 'checkpoint'
              ? '提问桥不可用（面板未加载或版本不匹配）；按 L3a 处理：先 guide_control(pause) 撤权，再 guide_propose 写建议并结束本轮，等待用户重新授权。不要伪造提问结果。'
              : '提问桥不可用（面板未加载或版本不匹配）；改为普通聊天提问，说明问题并在本轮结束，等待用户下一条消息。',
          }
        }
        // A scoped "continue" must have the actual label, never a model alias.
        const options = delegated ? CHECKPOINT_OPTIONS : Array.isArray(args.options) && args.options.length > 0
          ? args.options
          : args.kind === 'checkpoint' ? CHECKPOINT_OPTIONS : undefined
        const childId = exec.agent?.session?.header?.id
        if (typeof childId !== 'string' || childId === '') {
          return { ok: false, status: 'rejected', message: 'GUIDE_ASK_INVALID: 缺少指导会话标识' }
        }
        let cancelled = false
        const onAbort = () => { cancelled = true; service.cancel?.(childId, 'aborted') }
        try { exec.signal?.addEventListener?.('abort', onAbort, { once: true }) } catch {}
        let answer
        try {
          answer = await service.ask({
            childId,
            parentSessionId: typeof exec.agent?.session?.header?.parentSession === 'string'
              ? exec.agent.session.header.parentSession : null,
            kind: args.kind ?? 'decision',
            question: scope?.text ?? args.question,
            options,
            allowCustom: !delegated && args.allowCustom !== false,
            customLabel: delegated ? undefined : args.customLabel,
            timeoutMs: config.askTimeoutMs,
          })
        } finally {
          try { exec.signal?.removeEventListener?.('abort', onAbort) } catch {}
        }
        const result = {
          ok: answer.status === 'answered',
          status: answer.status,
          questionId: answer.questionId,
          choiceId: answer.choiceId ?? null,
          choiceLabel: answer.choiceId ? labelOf(options ?? [], answer.choiceId) : null,
          customText: answer.customText ?? null,
          cancelled,
          revoked: false,
        }
        const checkpoint = args.kind === 'checkpoint'
        const answered = answer.status === 'answered'
        const stop = answered && answer.choiceId === 'stop'
        const discuss = answered && answer.choiceId === 'discuss'
        // Continue is the only answer that keeps authority; it is valid for this
        // turn only and is bound to the same work item and current taskDigest.
        const continued = checkpoint && answered && answer.choiceId === 'continue'
        // Checkpoint failures are fail-closed: an unanswered, aborted, paused or
        // refused checkpoint must not leave a live execute grant behind.
        const mustRevoke = checkpoint && (stop || discuss || answer.status === 'paused'
          || answer.status === 'skipped' || answer.status === 'timeout' || answer.status === 'aborted')
        const lastAsk = {
          questionId: answer.questionId ?? null,
          question: delegated ? '委托执行检查点' : args.question,
          kind: args.kind ?? 'decision',
          status: answer.status,
          choiceId: answer.choiceId ?? null,
          customText: answer.customText ?? null,
          at: new Date().toISOString(),
        }
        if (answer.status === 'paused') {
          result.message = 'GUIDE_ASK_PAUSED: 用户选择暂停并说明；立即停止当前执行，不要调用任何工具。向用户说明原本要执行什么、为什么需要授权、风险/影响和下一步需要什么授权，然后等待下一条消息。'
        }
        if (mustRevoke) {
          try {
            await runtime.record(exec, (state) => {
              const next = { ...state, lastAsk, proposal: null, checkpoint: null }
              if (discuss) {
                next.mode = 'discuss'
                next.phase = 'aligning'
                next.grant = null
                next.paused = false
                next.reason = '检查点：先讨论'
              } else {
                // stop, pause, timeout and abort all leave no live execution grant.
                next.mode = 'discuss'
                next.phase = 'aligning'
                next.grant = null
                next.paused = true
                next.reason = answer.status === 'paused' ? '检查点：用户暂停并说明'
                  : stop ? '检查点：用户停止'
                    : answer.status === 'skipped' ? '检查点：已跳过，已暂停'
                      : answer.status === 'timeout' ? '检查点：未回答，已暂停' : '检查点：已中止，已暂停'
              }
              return next
            })
            result.revoked = true
          } catch (error) {
            result.ok = false
            result.status = 'revocation-failed'
            result.message = `GUIDE_REVOKE_FAILED: 检查点结果已收到，但撤权写入失败（${error.message}）；当前授权可能仍然有效。请立即调用 guide_control(pause)，并明确告知用户不要继续。`
            return result
          }
        } else if (continued) {
          // Keep mode/grant/delegation. The guard only accepts a checkpoint whose
          // turnSeq, work item and taskDigest still match, so this is a per-turn
          // confirmation, not a standing waiver.
          try {
            const latest = await store.read(exec)
            const workItemId = run.grant?.workItemId ?? run.delegation?.workItemId ?? ''
            if (!latest.exists) throw new Error('GUIDE_STATE_MISSING: 没有项目简报，无法记录检查点')
            runtime.requireMode(exec, latest.state, workItemId, 'execute')
            const nextCheckpoint = {
              turnSeq: run.turnSeq,
              workItemId,
              digest: taskDigest(latest.state, workItemId),
              ...(scope ? { actions: scope.hashes } : {}),
              at: new Date().toISOString(),
            }
            await runtime.record(exec, state => {
              if (cancelled || exec.signal?.aborted || state.mode !== 'execute' || state.paused
                || state.turnSeq !== run.turnSeq || digest(state.delegation ?? state.grant) !== digest(run.delegation ?? run.grant)) {
                throw new Error('等待期间授权或回合已变化')
              }
              return { ...state, lastAsk, checkpoint: nextCheckpoint }
            })
            result.checkpoint = nextCheckpoint
          } catch (error) {
            result.ok = false
            result.status = 'checkpoint-failed'
            result.message = `GUIDE_CHECKPOINT_FAILED: 用户选择了继续，但检查点写入失败（${error.message}）；下一步写/执行仍会被守卫拒绝。请重新发起检查点或由用户重新授权。`
            return result
          }
        } else {
          try {
            await runtime.record(exec, state => ({ ...state, lastAsk }))
          } catch (error) {
            result.auditWarning = error.message
          }
        }
        return result
      } catch (error) {
        return { ok: false, status: 'rejected', message: `${error.code ?? 'GUIDE_ASK_ERROR'}: ${error.message}` }
      }
    },
  })
}
