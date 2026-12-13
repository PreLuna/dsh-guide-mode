import { defineTool } from '../define-tool.js'
import { runOpenSpec, safeFile, workspaceDigest } from '../integrations.js'
import { taskDigest } from '../runtime.js'
import { rememberState } from '../state-block.js'

export function createOpenSpecTool({ ctx, store, cache, runtime, readReceipt }) {
  return defineTool({ name: 'guide_openspec',
    description: '受控 OpenSpec 2.2.0：doctor/init/create/status/instructions/validate/archive。任务 all_done 只说明勾选完成，不能代替 guide_verify。规划写入需真人 /guide-mode plan W1；归档还需本会话的真实验收。',
    parameters: {
      action: { type: 'string', enum: ['doctor', 'init', 'create', 'status', 'instructions', 'validate', 'archive'], required: true },
      workItemId: { type: 'string', description: '产生副作用时必填；对应用户授权工作项。' },
      change: { type: 'string', description: '变更名：小写字母/数字/连字符。' },
      artifact: { type: 'string', enum: ['proposal', 'specs', 'design', 'tasks', 'apply'] },
      description: { type: 'string', description: 'create 的简短描述。' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message ?? value.stdout ?? JSON.stringify(value) }] },
    async execute(args, exec) {
      try {
        const mutates = ['init', 'create', 'archive'].includes(args.action)
        const record = await store.read(exec)
        if (record.exists) rememberState(cache, exec, record.state)
        if (mutates) {
          if (!record.exists) throw new Error('先建立项目简报')
          runtime.requireMode(exec, record.state, args.workItemId, 'plan')
        }
        if (!['doctor', 'init'].includes(args.action) && !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(args.change ?? '')) throw new Error('需要有效的 change 名称')
        if (args.action === 'archive') {
          const run = runtime.stateFor(exec.agent.session)
          const cwd = exec.agent.session.header.cwd
          const item = record.state.workItems.find(entry => entry.id === args.workItemId)
          let accepted
          try {
            if (item?.verification.sourceRef) accepted = await readReceipt(exec, { ...item.verification.sourceRef, workItemId: item.id }, record.state)
          } catch { /* The explicit gate below explains why archive cannot proceed. */ }
          if (!accepted?.ok || accepted.kind !== 'verification' || accepted.change !== args.change || accepted.issuer !== 'guide-v2' || accepted.evidenceEpoch !== (item?.evidenceEpoch ?? 0) || !item?.changeRefs?.includes(args.change)
            || accepted.invalidatedBy || item?.verification.status !== 'passed' || item.status !== 'verified'
            || accepted.taskDigest !== taskDigest(record.state, args.workItemId)
            || accepted.snapshot !== workspaceDigest(cwd) || accepted.changeDigest !== workspaceDigest(safeFile(cwd, `openspec/changes/${args.change}`))) throw new Error('GUIDE_ARCHIVE_UNVERIFIED: 请先 guide_verify 验收当前源码与变更；勾选任务不能授权归档')
          const progress = await runOpenSpec(ctx, exec, ['instructions', 'apply', '--change', args.change, '--json'])
          if (progress.exitCode !== 0 || JSON.parse(progress.stdout).state !== 'all_done') throw new Error('GUIDE_ARCHIVE_INCOMPLETE: 变更还有未完成任务')
          const validation = await runOpenSpec(ctx, exec, ['validate', args.change, '--strict'])
          if (validation.exitCode !== 0) throw new Error(`GUIDE_ARCHIVE_INVALID: ${validation.stdout}${validation.stderr}`)
        }
        const commands = {
          doctor: ['--version'], init: ['init', '--tools', 'dsh', '--scope', 'project', '--no-animation'],
          create: ['new', 'change', args.change, '--json', ...(args.description ? ['--description', args.description] : [])],
          status: ['status', '--change', args.change, '--json'],
          instructions: ['instructions', args.artifact ?? 'apply', '--change', args.change, '--json'],
          validate: ['validate', args.change, '--strict'],
          archive: ['archive', args.change, '--yes'],
        }
        const outcome = await runOpenSpec(ctx, exec, commands[args.action])
        if (args.action === 'create' && outcome.exitCode === 0 && !outcome.denied && !outcome.timedOut && !outcome.aborted) {
          const updated = await store.update(exec, { action: 'bind_change', payload: { id: args.workItemId, change: args.change } })
          rememberState(cache, exec, updated.state)
        }
        let data
        if (outcome.exitCode === 0 && ['create', 'status', 'instructions'].includes(args.action)) {
          try { data = JSON.parse(outcome.stdout) } catch { throw new Error('GUIDE_OPENSPEC_OUTPUT: CLI 未返回完整 JSON，不据此推进状态') }
        }
        return { ok: outcome.exitCode === 0 && !outcome.denied && !outcome.timedOut && !outcome.aborted,
          status: outcome.exitCode === 0 ? 'completed' : 'failed', ...outcome, ...(data ? { data } : {}) }
      } catch (error) { return { ok: false, status: 'rejected', message: error.message } }
    },
  })
}
