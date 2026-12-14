/** Human command, outside the model tool surface, is the authorization origin. */
import { randomUUID } from 'node:crypto'
import { taskDigest, taskDocDigest, taskScopeDigest } from './runtime.js'
import { rememberState } from './state-block.js'
import { workspaceDigest } from './integrations.js'
import { createVerifyTool } from './tools/guide-verify.js'
import { list as listSnapshots, preview as previewSnapshot, restore as restoreSnapshot } from './snapshot.js'

// Sessions currently executing a composer command. The handler uses this to
// skip `agent.followup`: the composer layer enters the task in the same model
// turn. Keyed by session id because command invocations may pass an equivalent
// agent wrapper rather than the same object.
const composerSessions = new Set()
// Pending item edits are host-side drafts. They are never project data and are
// discarded on process restart; `apply` still re-reads and checks the version.
const itemProposals = new Map()

function itemProposalQueue(exec) {
  const key = exec?.agent?.session?.header?.id ?? 'unknown'
  let queue = itemProposals.get(key)
  if (queue === undefined) {
    queue = new Map()
    itemProposals.set(key, queue)
  }
  return queue
}

function itemUpdateOf(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('GUIDE_ITEM_PAYLOAD: 需要对象')
  const op = data.op
  const item = data.item
  if (op !== 'add' && op !== 'edit') throw new Error('GUIDE_ITEM_OP: op 只能是 add 或 edit')
  if (item === null || typeof item !== 'object' || Array.isArray(item)) throw new Error('GUIDE_ITEM_PAYLOAD: item 需要对象')
  const payload = { ...item }
  if (op === 'edit' && (typeof payload.id !== 'string' || payload.id.trim() === '')) throw new Error('GUIDE_ITEM_ID: edit 需要 id')
  if (op === 'add' && (typeof payload.title !== 'string' || payload.title.trim() === '')) throw new Error('GUIDE_ITEM_TITLE: add 需要 title')
  if (typeof payload.why !== 'string' || payload.why.trim() === '') payload.why = '用户通过面板编辑工作项'
  return { action: op === 'add' ? 'add_work_item' : 'revise_work_item', payload }
}

/** One `item propose|apply` line: the JSON body after the subcommand. */
export function parseItemCommand(input) {
  const match = /^item\s+(propose|apply)\s+([\s\S]+)$/u.exec(input)
  if (match === null) throw new Error('用法：/guide-mode item propose {json} 或 /guide-mode item apply {json}')
  let data
  try { data = JSON.parse(match[2]) } catch (error) { throw new Error(`GUIDE_ITEM_JSON: ${error.message}`) }
  let update
  try {
    update = itemUpdateOf(data)
  } catch (error) {
    // `apply {proposalId}` is the compact second half of the two-step flow;
    // the stored proposal supplies op/item.
    if (match[1] === 'apply' && typeof data?.proposalId === 'string' && data.proposalId !== '') update = null
    else throw error
  }
  return { subcommand: match[1], data, update }
}

/** Clear authority bound to an item whose definition just changed. */
async function invalidateItemAuthority(exec, runtime, before, after, id) {
  let changed = false
  try { changed = taskDigest(before, id) !== taskDigest(after, id) } catch { changed = true }
  if (!changed) return false
  await runtime.record(exec, state => ({
    ...state,
    grant: state.grant?.workItemId === id ? null : state.grant,
    delegation: state.delegation?.workItemId === id ? null : state.delegation,
    checkpoint: state.checkpoint?.workItemId === id ? null : state.checkpoint,
    proposal: null,
    reason: '工作项定义已修改，旧授权已失效',
  }))
  return true
}

/**
 * A brief that cannot be read is not a permission decision. Say what failed,
 * that nothing was granted, and how to recover. The panel summary is a read
 * model only: it may list work items this command refuses, so the refusal has
 * to explain itself instead of surfacing a bare JSON path.
 *
 * The guide session cannot repair `.guide/PROJECT.md` (the guard protects it
 * and `guide_update` reads the brief first), so the hint must not send the user
 * there.
 */
const STATE_ERROR_HINTS = {
  GUIDE_STATE_INVALID: '项目简报没有通过完整校验',
  GUIDE_STATE_INVALID_JSON: '项目简报的 <!-- guide-state … --> 块不是合法 JSON',
  GUIDE_STATE_MISSING_BLOCK: '项目简报里找不到 <!-- guide-state … --> 状态块',
  GUIDE_STATE_UNTERMINATED_BLOCK: '项目简报的 <!-- guide-state … --> 状态块没有闭合',
}

/** Command feedback text; only unreadable-brief errors get the recovery hint. */
export function commandErrorText(error) {
  const hint = typeof error?.code === 'string' ? STATE_ERROR_HINTS[error.code] : undefined
  if (hint === undefined) return error?.message ?? String(error)
  const detail = typeof error.message === 'string' && error.message !== '' ? `（${error.message}）` : ''
  return `${hint}${detail}。本次命令没有产生或改变授权。\n`
    + '修复：先从 git 或备份恢复 .guide/PROJECT.md；没有备份时，先保留需要的人读内容，删除该文件后重新发送 /guide-mode setup <目标> 建档。\n'
    + '面板摘要只用于展示，不是授权依据。'
}

/** Trailing task of a `plan`/`execute` composer command, if present. */
export function composerCommandTask(line) {
  if (typeof line !== 'string') return undefined
  const match = /^\/guide-mode\s+(?:plan|execute)\s+\S+(?:\s+([\s\S]+))?$/u.exec(line)
  const task = match?.[1]?.trim()
  return task === undefined || task === '' ? undefined : task
}

/**
 * One `/guide-mode …` line the user typed into the guide conversation's own
 * composer, or undefined when this claimed batch is not exactly one such line.
 *
 * The child composer has no reachable Host command catalog on 0.2.2 (D01), so
 * the native slash claim never runs there. This boundary restores the old
 * habit — type the command at the start of the chat input — without a second
 * input field: only a single direct user message whose whole text is one
 * command line is eligible. Queued batches with other prose are left alone so
 * a rejected turn can never drop the user's other message.
 */
export function composerCommandLine(messages) {
  if (!Array.isArray(messages)) return undefined
  const userMessages = messages.filter(message => message?.source?.kind === 'user')
  if (userMessages.length !== 1) return undefined
  const message = userMessages[0]
  const texts = (Array.isArray(message.content) ? message.content : [])
    .filter(block => block?.type === 'text')
    .map(block => block.text)
  // A command is one bare line. Images/files/other blocks are a draft, not a
  // command; letting them through would either drop the attachment or send
  // the command text to the model, so fail closed here.
  if (texts.length !== 1 || (message.content ?? []).some(block => block?.type !== 'text')) return undefined
  const line = texts[0].trim()
  if (!/^\/guide-mode(?:\s|$)/u.test(line) || line.includes('\n') || line.includes('\r')) return undefined
  return line
}

/**
 * Detect a command-shaped draft that is not eligible (attachment, extra block,
 * or prose in the same user message). The pre-step rejects this instead of
 * silently handing it to the model.
 */
export function composerCommandCandidate(messages) {
  if (!Array.isArray(messages)) return undefined
  const userMessages = messages.filter(message => message?.source?.kind === 'user')
  if (userMessages.length !== 1) return undefined
  const content = Array.isArray(userMessages[0].content) ? userMessages[0].content : []
  const text = content.find(block => block?.type === 'text')?.text
  return typeof text === 'string' && /^\/guide-mode(?:\s|$)/u.test(text.trim()) ? text.trim() : undefined
}

/**
 * Execute a guide command typed into the guide conversation composer.
 *
 * This runs at the agent's pre-step boundary, after the native prompt path has
 * cold-resumed the child if needed. A successful command owns the turn and is
 * rejected before the model sees the line; the command's own `command/run` /
 * `command/done` events and the guide runtime record are the durable result.
 * Unknown lines and batches containing other prose fall through to `next()`.
 */
export function registerComposerCommand(ctx, { createUserMessage, store, cache } = {}) {
  if (typeof ctx.on !== 'function' || typeof ctx.commands?.execute !== 'function') return
  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    // Refresh only the prompt cache; this never writes project data and never
    // updates the recorded read provenance. If the brief changed out of band,
    // the state block can now show the cached version differs from the last
    // explicit guide_brief(read).
    if (store !== undefined && cache !== undefined) {
      try {
        const record = await store.read({ agent, signal })
        if (record.exists) cache.set(agent.session, record.state)
        else cache.delete(agent.session)
      } catch {
        cache.delete(agent?.session)
      }
    }
    const line = composerCommandLine(messages)
    if (line === undefined) {
      if (composerCommandCandidate(messages) !== undefined) {
        ctx.logger?.warn?.('guide-mode composer command rejected: command-shaped draft has attachments or extra content')
        return { kind: 'reject' }
      }
      return decision
    }
    const task = composerCommandTask(line)
    const composerSession = agent?.session?.header?.id
    let execution
    if (composerSession !== undefined) composerSessions.add(composerSession)
    try {
      execution = await ctx.commands.execute(agent, line, [], signal)
    } catch (error) {
      ctx.logger?.warn?.(`guide-mode composer command failed: ${error instanceof Error ? error.message : String(error)}`)
      return { kind: 'reject' }
    } finally {
      if (composerSession !== undefined) composerSessions.delete(composerSession)
    }
    // An unregistered command keeps the old prompt behavior instead of
    // swallowing the user's text.
    if (execution === undefined) return decision
    if (task !== undefined && execution.result?.kind === 'success') {
      // Deliver the trailing task in this model turn. Waiting for a next-turn
      // followup leaves the task pending and can preempt the user's later
      // instruction with an older intent.
      try {
        const makeMessage = createUserMessage ?? (await import('@deepseek-ai/dsh-llm')).createUserMessage
        return {
          kind: 'enter',
          messages: [makeMessage({ content: [{ type: 'text', text: task }], source: { kind: 'user' } })],
        }
      } catch (error) {
        ctx.logger?.warn?.(`guide-mode composer task delivery failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    return { kind: 'reject' }
  })
}

// The wizard supplies text, never IDs, permissions, evidence or lifecycle state.
function parseDraft(text) {
  const fail = () => { throw new Error('GUIDE_DRAFT_INVALID: 请检查目标、首项和一条人工验收标准，重新预览。') }
  let data
  try { data = JSON.parse(text) } catch { fail() }
  const only = (value, keys) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) fail()
  }
  const field = value => {
    if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f]|<!-- guide-state|-->/u.test(value) || value.length > 2000) fail()
    return value.trim()
  }
  only(data, ['goal', 'item'])
  const { item } = data
  only(item, ['title', 'why', 'completionCriteria', 'acceptanceCriteria'])
  if (!Array.isArray(item.acceptanceCriteria) || item.acceptanceCriteria.length !== 1) fail()
  const [criterion] = item.acceptanceCriteria
  only(criterion, ['id', 'method', 'text', 'required'])
  if (criterion.id !== 'C1' || criterion.method !== 'user' || criterion.required !== true) fail()
  return { goal: field(data.goal), item: { title: field(item.title), why: field(item.why),
    completionCriteria: field(item.completionCriteria), acceptanceText: field(criterion.text) } }
}

export function registerGuideCommand(ctx, deps) {
  const { store, cache, runtime, createUserMessage } = deps
  const verify = createVerifyTool(deps)
  ctx.commands?.register({
    name: 'guide-mode', description: 'setup 目标 | draft {json} | migrate | add 工作包标题 | item propose|apply {json} | delegate plan|verify|execute W1 | undo [快照id] | resume W1 | discuss | plan W1 [任务] | execute W1 [任务] | pause | accept W1 [C2,C3] [--version 版本号 [--verify]]',
    input: { hint: 'discuss' },
    async handler(invocation) {
      const exec = { agent: invocation.agent, signal: invocation.signal }
      const input = invocation.rawInput.trim()
      const parsed = /^(\S+)(?:\s+(\S+))?(?:\s+([\s\S]*))?$/.exec(input)
      const mode = parsed?.[1] ?? 'discuss', id = parsed?.[2], task = parsed?.[3]?.trim() ?? ''
      try {
        if (mode === 'item') {
          const parsedItem = parseItemCommand(input)
          const proposalId = typeof parsedItem.data.proposalId === 'string' ? parsedItem.data.proposalId : undefined
          let applyUpdate = parsedItem.update
          let expectedVersion = Number.isSafeInteger(parsedItem.data.expectedVersion)
            ? parsedItem.data.expectedVersion : undefined
          let proposal
          if (proposalId !== undefined) {
            proposal = itemProposalQueue(exec).get(proposalId)
            if (proposal === undefined) throw new Error('GUIDE_ITEM_PROPOSAL: 预览不存在或已过期，请重新 propose')
            applyUpdate = proposal.update
            // A proposal is bound to the version it previewed. A caller-supplied
            // version must never widen that binding.
            expectedVersion = proposal.expectedVersion
          }
          if (applyUpdate === null || applyUpdate === undefined) throw new Error('GUIDE_ITEM_PAYLOAD: 缺少 op/item，或有效的 proposalId')
          const preview = await store.preview(exec, { ...applyUpdate, userApproved: true, expectedVersion })
          const state = preview.state
          const item = applyUpdate.action === 'add_work_item'
            ? state.workItems.at(-1)
            : state.workItems.find(entry => entry.id === applyUpdate.payload.id)
          if (item === undefined) throw new Error('GUIDE_ITEM_MISSING: 预览没有生成工作项')
          const payload = {
            action: applyUpdate.action, item, expectedVersion: preview.expectedVersion,
            invalidation: applyUpdate.action === 'revise_work_item'
              ? '修改验收条目会使现有授权/回执失效' : null,
          }
          if (parsedItem.subcommand === 'propose') {
            const newProposalId = randomUUID()
            itemProposalQueue(exec).set(newProposalId, { proposalId: newProposalId, expectedVersion: preview.expectedVersion,
              update: applyUpdate, at: new Date().toISOString() })
            return { kind: 'success', text: `已生成工作项预览 ${newProposalId}（v${preview.expectedVersion}）：${item.id} ${item.title}。尚未写入项目；确认后发送 item apply。${applyUpdate.action === 'revise_work_item' ? ' 修改验收条目会使现有授权和旧回执失效。' : ''}`,
              data: { ...payload, proposalId: newProposalId } }
          }
          // apply: a direct payload is allowed after the panel's confirmation;
          // a proposal id may also be supplied for a two-step CLI flow.
          const before = await store.read(exec)
          const updated = await store.update(exec, { ...applyUpdate, userApproved: true, expectedVersion, strictVersion: expectedVersion !== undefined })
          const wrote = applyUpdate.action === 'add_work_item'
            ? updated.state.workItems.at(-1)
            : updated.state.workItems.find(entry => entry.id === applyUpdate.payload.id)
          if (proposalId !== undefined) itemProposalQueue(exec).delete(proposalId)
          rememberState(cache, exec, updated.state)
          if (wrote !== undefined && applyUpdate.action === 'revise_work_item' && before.exists) {
            await invalidateItemAuthority(exec, runtime, before.state, updated.state, wrote.id)
          }
          return { kind: 'success', text: `已写入 ${wrote?.id ?? ''} ${wrote?.title ?? ''}；项目简报 v${updated.state.version}。面板不会直接写文件，本次来源是用户命令。`,
            data: { ...payload, item: wrote, version: updated.state.version, proposalId: proposalId ?? null } }
        }
        if (mode === 'delegate') {
          // The user's one command is the delegation origin. It is the only
          // place a standing delegation is created; the model may only toggle
          // discuss↔the original scope inside it (guide_mode) and can never
          // create, upgrade or widen authority.
          const rest = input.replace(/^delegate\b/u, '').trim()
          const parts = rest === '' ? [] : rest.split(/\s+/u)
          const scope = parts[0], itemId = parts[1]
          if (!['plan', 'verify', 'execute'].includes(scope) || parts.length !== 2 || itemId === undefined || itemId === '') {
            throw new Error('用法：/guide-mode delegate plan|verify|execute W1')
          }
          const record = await store.read(exec)
          if (!record.exists) throw new Error('当前目录没有指导项目：先发送 /guide-mode setup 目标 建立简报')
          const item = record.state.workItems.find(entry => entry.id === itemId)
          if (!item) throw new Error(`工作项 ${itemId} 不存在`)
          if (item.status === 'deferred' || item.status === 'verified') throw new Error('该工作项已暂缓或已验证，不能建立 standing 委托')
          if (item.goalRelevance !== undefined && item.goalRelevance !== 'current') throw new Error('该工作项不在当前目标范围，不能建立 standing 委托')
          if (scope === 'execute' && (item.status === 'blocked' || item.preconditions?.some(entry => entry.status !== 'met'))) {
            throw new Error('工作项阻塞或前置条件未满足，不能建立 execute 委托；可先委托 plan 或 verify 核查条件')
          }
          const delegation = {
            scope, workItemId: item.id, digest: taskDigest(record.state, item.id),
            scopeDigest: taskScopeDigest(record.state, item.id), docDigest: taskDocDigest(record.state, item.id),
            standing: true, sessionId: exec.agent.session.header.id ?? null, at: new Date().toISOString(),
          }
          await runtime.record(exec, state => ({
            ...state,
            mode: scope,
            phase: 'ready',
            grant: null,
            paused: false,
            proposal: null,
            checkpoint: null,
            delegation,
            reason: `用户委托 ${scope} 选择权`,
          }))
          const text = scope === 'plan'
            ? `已把 ${item.id} 的 plan 选择权委托给指导：可写 openspec/ 和 _bmad-output/，文档字段可由本会话自回基；代码执行仍需用户授权。`
            : scope === 'verify'
              ? `已把 ${item.id} 的 verify 选择权委托给指导：可运行已绑定验收测试、可写 openspec/ 和 _bmad-output/；不能写代码或任意 shell。`
              : `已委托 ${item.id} 的执行权限，可修改工作区并执行命令。每轮动手前都会列出清单，只有你选「继续」才会执行。标准或范围改变后需要重新授权。客户端限制仍然有效。`
          return { kind: 'success', text }
        }
        if (mode === 'setup' || mode === 'draft') {
          const payload = input.slice(mode.length).trim()
          if (!payload) throw new Error('用法：/guide-mode setup 你要实现的目标')
          const created = await store.create(exec, mode === 'draft' ? parseDraft(payload) : { goal: payload })
          if (mode === 'draft' && !created.created) throw new Error('GUIDE_DRAFT_EXISTS: 已有项目简报，请刷新面板后继续原项目。未覆盖原文件。')
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', grant: null, phase: 'aligning', paused: false, delegation: null, proposal: null, checkpoint: null, reason: '' }))
          rememberState(cache, exec, created.state)
          if (mode === 'draft') return { kind: 'success', text: '已创建简报和首项 W1。当前只讨论，请先核对完成标准，再决定是否授权。' }
          return { kind: 'success', text: `已${created.created ? '创建' : '读取'}项目简报；当前仍是讨论模式。请让指导先整理 W1 的目标与完成标准，再发送 /guide-mode delegate plan W1 授权规划。` }
        }
        if (mode === 'migrate') {
          if (id) throw new Error('用法：/guide-mode migrate')
          const record = await store.ensureCurrent(exec)
          if (!record.exists) throw new Error('没有可迁移的项目')
          rememberState(cache, exec, record.state)
          return { kind: 'success', text: '项目已使用 schema 2；旧格式首次落盘前已备份，历史授权没有恢复。' }
        }
        if (mode === 'undo') {
          // Undo is a user file operation, never an authorization: it may run in
          // discuss too, but it must not touch mode/grant/failure budget.
          if (task) throw new Error('用法：/guide-mode undo，或 /guide-mode undo <快照id>；不接受其他文字。撤销不改变模式、授权和失败预算。')
          const cwd = exec.agent.session.header.cwd
          const sessionId = exec.agent.session.header.id
          if (!id) {
            const rows = listSnapshots(cwd, { sessionId, limit: 5 })
            if (!rows.length) return { kind: 'success', text: '当前会话没有可撤销的写前快照。指导模式只会在授权内的 write/edit 前记录快照；shell 和主会话写入不在其中。' }
            const lines = ['最近 5 条写前快照（仅预览，未改动任何文件）：']
            for (const entry of rows) lines.push(`#${entry.id} ${entry.at} ${entry.existed ? '恢复' : '删除'} ${entry.path}${entry.workItemId ? `（${entry.workItemId}）` : ''}`)
            lines.push('撤销会用快照覆盖当前文件，或删除快照后新建的文件，当前未保存的修改可能丢失。核对后发送 /guide-mode undo <快照id>；撤销不改变模式、授权和失败预算。')
            return { kind: 'success', text: lines.join('\n') }
          }
          const info = previewSnapshot(id, cwd)
          const restored = restoreSnapshot(id, cwd)
          const action = restored.action === 'restore'
            ? `已用写入前快照恢复 ${restored.path}，当前内容已被覆盖`
            : restored.removed ? `已删除快照之后新建的 ${restored.path}，该文件当前内容已丢弃`
              : `快照之后新建的 ${restored.path} 当前已不存在，撤销没有改动文件`
          const text = `已撤销 #${restored.id}：${action}。模式、授权和失败预算未改变。`
          try {
            await runtime.record(exec, state => ({ ...state, lastUndo: {
              id: restored.id, action: restored.action, path: restored.path, at: new Date().toISOString(),
              workItemId: info.workItemId, tool: info.tool, mode: state.mode,
              currentHashBefore: info.currentHash, snapshotHash: info.snapshotHash } }))
          } catch (error) {
            return { kind: 'error', text: `${text} 但撤销记录未写入会话运行记录：${error.message}。` }
          }
          return { kind: 'success', text }
        }
        if (mode === 'add') {
          const title = input.replace(/^add\s*/, '').trim()
          if (!title) throw new Error('用法：/guide-mode add 工作包标题')
          const result = await store.update(exec, { action: 'add_work_item', userApproved: true, payload: { title, why: '用户通过宿主命令新增项目工作包' } })
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', grant: null, phase: 'aligning', paused: false, delegation: null, proposal: null, checkpoint: null, reason: '' }))
          rememberState(cache, exec, result.state)
          return { kind: 'success', text: `已建立 ${result.state.workItems.at(-1).id}，仍未授权执行；先明确完成标准。` }
        }
        if (mode === 'resume') {
          const record = await store.ensureCurrent(exec)
          const item = record.state?.workItems.find(entry => entry.id === id)
          if (!item || task || item.status !== 'deferred') throw new Error('resume W1 仅恢复用户暂缓的工作项；不会跳过阻塞条件')
          const result = await store.update(exec, { action: 'set_status', expectedVersion: record.state.version,
            payload: { id, status: 'doing', note: `${item.note ?? ''}；用户通过 /guide-mode resume 恢复` } })
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', phase: 'aligning', paused: false, grant: null, delegation: null, proposal: null, checkpoint: null, reason: '' }))
          rememberState(cache, exec, result.state)
          return { kind: 'success', text: `已恢复 ${id}，尚未授予执行权限。` }
        }
        if (mode === 'discuss' || mode === 'pause') {
          if (id) throw new Error(`/guide-mode ${mode} 不接受附加文字；请单独发送命令，再发送你的问题。当前权限未改变。`)
          await runtime.record(exec, state => ({ ...state, mode: 'discuss', phase: 'aligning', grant: null,
            paused: mode === 'pause', delegation: null, proposal: null, checkpoint: null, reason: mode === 'pause' ? '用户暂停' : '' }))
          return { kind: 'success', text: mode === 'pause' ? '已暂停指导执行；仍可读取和解释。' : '已切换为讨论：可以读取和解释，不能修改项目文件或执行命令。' }
        }
        if (!['plan', 'execute', 'accept'].includes(mode) || !id) throw new Error('用法：/guide-mode discuss，或 /guide-mode plan W1，或 /guide-mode execute W1，或 /guide-mode accept W1')
        const composer = composerSessions.has(exec.agent?.session?.header?.id)
        let followup
        if (task && mode !== 'accept' && !composer) {
          if (typeof invocation.agent.followup !== 'function') throw new Error('当前宿主不支持命令后续消息；请先单独发送授权命令，再另发任务。当前权限未改变。')
          const makeMessage = createUserMessage ?? (await import('@deepseek-ai/dsh-llm')).createUserMessage
          followup = makeMessage({ content: [{ type: 'text', text: task }], source: { kind: 'user' } })
        }
        // Invalid work-item commands must remain read-only, including legacy projects.
        const current = await store.read(exec)
        const cwd = exec.agent.session.header.cwd
        if (!current.exists) throw new Error(`当前目录没有指导项目：${cwd}\n请先选择正确的工作区；新项目可发送 /guide-mode setup 项目目标 建立草案。`)
        if (!current.state.workItems.some(entry => entry.id === id)) {
          const choices = current.state.workItems.slice(0, 12).map(entry => `${entry.id}：${entry.title}`).join('；') || '暂无工作项'
          throw new Error(`工作项 ${id} 不存在。\n当前目录：${cwd}\n当前工作项：${choices}${current.state.workItems.length > 12 ? '；…' : ''}\n请先核对工作区和编号，再发送指令。本次没有新增授权，也没有提交附带任务。`)
        }
        // Panel confirmations are valid only for the version actually displayed.
        const confirmation = mode === 'accept' && /(?:^|\s)--/u.test(task)
          ? /^([^\s-][^\s]*) --version ([1-9]\d*)( --verify)?( --reuse)?$/u.exec(task) : undefined
        if (confirmation === null || (confirmation?.[4] && !confirmation[3])) throw new Error('GUIDE_CONFIRMATION_SCOPE: 请指定条目和有效的简报版本。')
        if (confirmation && (current.state.schema !== 2 || current.state.version !== Number(confirmation[2]))) {
          throw new Error('GUIDE_STALE_STATE: 简报已变化或需迁移。请刷新后核对条目，再确认。')
        }
        const record = confirmation ? current : await store.ensureCurrent(exec)
        const item = record.state.workItems.find(entry => entry.id === id)
        if (!item) throw new Error('项目在读取后发生变化，请重新核对工作项并发送指令。')
        const basis = taskDigest(record.state, id)
        if (mode === 'accept') {
          const manual = (item.acceptanceCriteria ?? []).filter(criterion => ['user', 'review'].includes(criterion.method))
          const criterionIds = task ? (confirmation?.[1] ?? task).split(/[\s,，]+/).filter(Boolean) : manual.filter(criterion => criterion.required !== false).map(criterion => criterion.id)
          if (!criterionIds.length || criterionIds.some(criterionId => !manual.some(criterion => criterion.id === criterionId))) throw new Error('GUIDE_CONFIRMATION_SCOPE: 只能确认已定义的人工/审查条目；自动测试项必须实际运行检查。用法：accept W1 C2,C3')
          // The project indexes receipts. Only original session records can prove them.
          const pending = new Set(criterionIds)
          const sources = new Map()
          for (const entry of [...(item.evidence ?? [])].reverse()) {
            if (!pending.size) break
            if (entry.kind !== 'confirmation' || !entry.sessionId) continue
            try {
              const prior = await deps.readReceipt(exec, { ...entry, workItemId: id }, record.state, sources)
              if (prior.ok && prior.kind === 'confirmation') {
                for (const key of prior.criterionIds ?? []) pending.delete(key)
              }
            } catch { /* An unavailable receipt cannot prove a check. */ }
          }
          if (pending.size && confirmation?.[4]) throw new Error('原确认已失效或无法读取。请刷新简报，重新试用后选择「重新确认」。')
          let saved = record
          if (pending.size) {
            const receipt = {
              id: `user:${invocation.commandId}`, workItemId: id, taskDigest: basis, kind: 'confirmation',
              issuer: 'guide-v2', sessionId: exec.agent.session.header.id, evidenceEpoch: item.evidenceEpoch ?? 0, criterionIds: [...pending],
              ok: true, at: new Date().toISOString(), ref: `用户通过 /guide-mode accept ${id} 确认当前完成标准`,
              snapshot: workspaceDigest(exec.agent.session.header.cwd),
            }
            saved = await store.update(exec, { action: 'record_check', expectedVersion: record.state.version, strictVersion: true, payload: { id, ok: true, evidence: { kind: 'confirmation', ref: receipt.id, at: receipt.at,
              sessionId: receipt.sessionId, criterionIds: receipt.criterionIds, evidenceEpoch: receipt.evidenceEpoch } } })
            await runtime.record(exec, state => ({ ...state, receipts: [...state.receipts.slice(-63), receipt] }))
            rememberState(cache, exec, saved.state)
          }
          if (confirmation?.[3]) {
            const prefix = !pending.size ? `沿用 ${id} 已核实的人工确认。` : `已记录 ${id} 的人工确认（${criterionIds.join('、')}）。`
            let result
            try {
              runtime.requireMode(exec, saved.state, id, 'plan')
              result = await verify.execute({ workItemId: id }, exec)
            } catch (error) {
              result = { status: 'unavailable', message: /GUIDE_AUTH_REQUIRED/.test(error.message) ? '请回到指导面板，点「授权验证」，再点「汇总已有确认」。无需重复确认。' : error.message }
            }
            const missing = result.criteria?.filter(row => row.required !== false && row.status !== 'passed').map(row => row.id) ?? []
            const detail = result.status === 'passed' ? '必需条目已通过核验。'
              : `尚未通过汇总核验。${missing.length ? '请检查 ' + missing.join('、') + '。' : ''}${result.message ?? ''}`
            return { kind: 'success', text: prefix + detail,
              data: { version: result.effects?.projectVersion ?? saved.state.version, verification: result.status } }
          }
          return { kind: 'success', text: `已记录 ${id} 的人工确认：${criterionIds.join('、')}。未替代任何自动测试项。` }
        }
        if (item.status === 'deferred') throw new Error('工作项已暂缓；请用户先 /guide-mode resume 工作项id')
        if (runtime.stateFor(exec.agent.session).lastCheck?.cleanupConfirmed === false) throw new Error('GUIDE_CHECK_CLEANUP: 上次进程清理未获确认；请先检查残留进程、重启宿主并在新会话继续，当前不授予新权限')
        if (mode === 'execute' && (item.status === 'blocked' || item.preconditions?.some(entry => entry.status !== 'met') || item.goalRelevance && item.goalRelevance !== 'current')) throw new Error('工作项阻塞、范围或前置条件未满足；可以先授权 plan 核查条件')
        await runtime.record(exec, state => ({ ...state, mode, phase: 'ready', paused: false, delegation: null, proposal: null, checkpoint: null, reason: '',
          grant: { workItemId: id, digest: basis, source: `command:${invocation.commandId}`, at: new Date().toISOString() },
          failures: { ...state.failures, [id]: 0 } }))
        rememberState(cache, exec, record.state)
        const message = mode === 'plan'
          ? `已授权为 ${id} 编写规划，允许修改 openspec/ 和 _bmad-output/；代码执行需切换 execute。`
          : `已授权执行 ${id}：${item.title}。任务范围内可修改工作区并执行命令；宿主沙箱和审批继续生效。`
        const budget = ' 本轮授权的功能失败次数从 0 开始；不会恢复旧的失效证据。'
        if (followup) {
          try { invocation.agent.followup(followup) }
          catch (error) { return { kind: 'error', text: `${message}${budget} 但后续任务提交失败：${error.message}。请另发任务文字，授权已生效。` } }
        }
        const suffix = composer && task !== ''
          ? ' 任务在同一回合继续。'
          : followup
            ? ' 附带任务已作为本会话的新消息提交。'
            : ' 如需开始工作，请再发送一条任务消息；此命令本身只切换权限。'
        return { kind: 'success', text: `${message}${budget}${suffix}` }
      } catch (error) { return { kind: 'error', text: commandErrorText(error) } }
    },
  })
}
