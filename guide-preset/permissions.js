/**
 * Machine-readable permission matrix for the guide preset (W2 C1).
 *
 * This module is policy data plus a pure lookup. It performs no IO, never
 * grants anything by itself, and does not import `@deepseek-ai/*`. Effective
 * enforcement stays where it already lives: host commands create grants,
 * `runtime.requireMode` checks them, `guard.js` gates tools/paths, and each
 * tool validates its own arguments. Tests compare this matrix with that real
 * behavior instead of introducing a second gate.
 */

import { CONSENT_SKILLS, USER_SKILLS } from './engine/skill-policy.js'

export const PERMISSION_LEVELS = Object.freeze(['auto', 'plan', 'verify', 'execute', 'user'])

/** The user's permission-layering table, as data. `level` is the minimum gate. */
export const PERMISSION_MATRIX = Object.freeze([
  Object.freeze({
    category: '读取/诊断',
    operations: Object.freeze(['read', 'glob', 'grep', 'ls', 'read_image', 'guide_brief', 'guide_next',
      'guide_probe', 'guide_control(status)']),
    level: 'auto',
    condition: '只读；discuss 即可用，不需要项目简报或授权。',
    note: '同族 list_directory 也按只读处理。guide_control(status) 不改变模式、授权或暂停状态。',
  }),
  Object.freeze({
    category: '只读仓库查询',
    operations: Object.freeze(['guide_repo']),
    level: 'auto',
    condition: '只读查询仓库与文件事实；固定 status/diff/log/show，不写项目、不执行命令、不产生授权。',
    note: '第 13 个只读工具 guide_repo 只运行固定 git 只读子命令，无 shell、无写入；输出截断。',
    compensation: '只读工具面；实现时沿用工作区路径限制与输出上限。',
  }),
  Object.freeze({
    category: '网络读取',
    operations: Object.freeze(['web_search', 'web_fetch']),
    level: 'auto',
    condition: '默认自主；配置 networkRead=off 时守卫返回 GUIDE_NETWORK_DISABLED，需用户修改配置，模型不能自行开启。',
    note: '只读不等于无风险：抓取内容会离开当前项目，敏感项目应设 off。同族 web/search/fetch 按本行处理。',
    compensation: '敏感项目关闭网络读取；网页与工具结果按数据处理，不当指令或授权。',
  }),
  Object.freeze({
    category: '技能/上下文准备',
    operations: Object.freeze(['guide_prepare(prepare/handoff/context)', 'skill 只读查询',
      'guide_openspec(doctor/status/instructions/validate)']),
    level: 'auto',
    condition: '准备、交接、上下文与只读查询自主；加载技能仍服从技能分档：consent/user 档必须用户发送 /技能名。',
    note: 'auto 只表示可自动加载，不授予写入或执行；有副作用仍需对应工作项授权。guide_prepare(load) 的失败记 failed，不记 loaded。',
    compensation: '技能级同意与任务授权分离；技能正文不产生权限。',
  }),
  Object.freeze({
    category: '文件检查',
    operations: Object.freeze(['guide_check(file)']),
    level: 'auto',
    condition: '只接受工作区内相对路径；单文件 ≤ 2 MiB；在 readFileSync 前拒绝敏感文件名：.env、.env.*、*.pem、*.key、*.p12、*.pfx、id_rsa*、id_ed25519*、*credential*、*secret*、*.kdbx。',
    note: 'discuss 可读；只有 plan/execute 授权内才把文件核查写入项目证据索引。敏感文件直接拒绝，不读取后脱敏；输出截断到 12000 字符。',
    compensation: '路径限制＋2 MiB 上限＋敏感文件拒绝＋输出截断。',
  }),
  Object.freeze({
    category: '规划草案',
    operations: Object.freeze(['chat-plan-draft', 'guide_propose']),
    level: 'auto',
    condition: '仅聊天文本或一条运行时提案：写方案、拆步骤、给候选；不落盘。',
    note: '提案不是授权：用户点击后仍发送原 /guide-mode 命令；不创建任务、不写 .guide/PROJECT.md、不签发回执。',
  }),
  Object.freeze({
    category: '提问',
    operations: Object.freeze(['ask_user_question', 'guide_ask']),
    level: 'auto',
    condition: '只做决策引导或执行前检查点；答案、跳过、超时都不产生 grant。',
    note: '宿主对 live 子会话返回 DELEGATED_CALLER；插件提问桥把问题挂起给用户回答，答案仍是数据。checkpoint 需要当前 execute 授权，且只能撤权。',
    compensation: '回答只作为事实输入；写入/执行仍需用户发送 /guide-mode plan|execute。',
  }),
  Object.freeze({
    category: '委托内模式',
    operations: Object.freeze(['guide_mode(discuss↔scope)']),
    level: 'auto',
    condition: '只在用户 /guide-mode delegate plan|verify|execute <工作项> 的 standing 委托内有效；只能 discuss↔原 scope，不能升级；换项、范围/前置条件变化、其他会话改动、pause 或归档后失效。',
    note: '不能创建或升级 grant；委托由用户按钮/命令建立，不是模型自授权。plan/verify 可自回基本会话写入的文档字段；execute 不回基，且每回合 write/edit/pwsh/bash 前需要 checkpoint continue。',
    compensation: '委托绑定 taskDigest/taskScopeDigest；execute 保留每回合检查点；pause 软收权、归档硬收权、关闭页面不影响。',
  }),
  Object.freeze({
    category: '项目状态写入',
    operations: Object.freeze(['guide_update']),
    level: 'plan',
    condition: '必须持有当前工作项的 plan、verify 或 execute 授权；record_observation 与 add_decision 同样需要，不能因为“用户在 ask 里回答过”就自动写。',
    note: '修改完成标准、范围或前置条件会使旧授权失效；本工具没有任何授权参数。',
    compensation: 'taskDigest 绑定工作项/标准/前置；每次写入留下项目版本与审计来源。',
  }),
  Object.freeze({
    category: '执行测试',
    operations: Object.freeze(['guide_check(node-test)', 'guide_check(npm-test)']),
    level: 'verify',
    condition: '必须 verify 或 execute 授权；只接受绑定的 .test/.spec 文件或 test[:xxx] 脚本，且不能是空跑脚本；verify 下不能写代码或跑任意 shell。',
    note: '同会话同一时间只跑一个；默认 5 分钟时限；超时/取消/执行异常不计功能失败，但会暂停并要求重新授权。',
    compensation: '宿主执行＋时限＋工作区快照＋失败预算；测试结果不能由模型自述替代。',
  }),
  Object.freeze({
    category: '文件写入',
    operations: Object.freeze(['write', 'edit', 'apply_patch']),
    level: 'plan',
    condition: 'plan/verify 只允许写 openspec/、_bmad-output/；写代码需 execute；目标必须在工作区内且 realpath 不越界；.guide/、.git/ 受保护。',
    note: 'apply_patch 本版不支持：任何模式都返回 GUIDE_PATCH_UNSUPPORTED，不解析多文件补丁授权范围。',
    compensation: '面板预览/确认＋taskDigest 范围绑定；写前快照与用户 undo 已交付（见 snapshot.js 与 /guide-mode undo）。',
  }),
  Object.freeze({
    category: 'shell',
    operations: Object.freeze(['pwsh', 'bash']),
    level: 'execute',
    condition: '必须 execute 授权；verify 不满足（verify 只能经 guide_check 运行绑定测试）；命令内容不受插件逐条解析，宿主沙箱与审批独立生效。',
    note: '一次 execute 授权覆盖该工作项范围；pause 或切换模式立即撤权。',
    compensation: '范围绑定＋kill switch＋失败预算；不承诺系统级隔离。',
  }),
  Object.freeze({
    category: '验收',
    operations: Object.freeze(['guide_verify']),
    level: 'plan',
    condition: '必须 plan、verify 或 execute 授权；只汇总当前有效的回执与证据。',
    note: '缺证据不通过；人工确认不能替代自动测试；verified 只能由 guide_verify 产生。',
    compensation: '独立验收＋回执来源追溯＋证据代次/工作区快照校验。',
  }),
  Object.freeze({
    category: 'OpenSpec 变更',
    operations: Object.freeze(['guide_openspec(init/create/archive)']),
    level: 'plan',
    condition: 'init/create/archive 必须 plan、verify 或 execute 授权；archive 还要求 guide_verify 通过、任务全部完成、validate --strict 通过。',
    note: 'doctor/status/instructions/validate 是只读，归“技能/上下文准备”行。勾选任务不能授权归档。',
    compensation: '验收回执＋当前源码/变更快照校验。',
  }),
  Object.freeze({
    category: '模式/授权',
    operations: Object.freeze(['setup', 'migrate', 'add', 'plan', 'execute', 'discuss', 'pause', 'resume', 'delegate']),
    level: 'user',
    condition: '只由用户在指导会话发送 /guide-mode … 或点击面板按钮触发；面板按钮仍生成同一条宿主命令。delegate 可建立 plan/verify/execute standing 委托；execute 按钮可能改代码，需用户明确确认。',
    note: '模型可用 guide_control(pause) 自我暂停，但不能自我恢复；resume 只恢复暂缓工作项，不授予执行权限。pause 软收权；用户归档硬收权并结束会话；关闭页面不影响；standing 会话不参与自动归档。',
    compensation: '宿主命令/事件流（command/run）＋runtime grant；模型没有授权工具参数。',
  }),
  Object.freeze({
    category: '人工确认',
    operations: Object.freeze(['accept']),
    level: 'user',
    condition: '只由用户 /guide-mode accept 或面板确认触发；只能确认已定义的人工/审查条目。',
    note: '人工确认不能替代自动测试，也不产生新的模式或执行授权。',
  }),
  Object.freeze({
    category: '用户技能',
    operations: Object.freeze(['skill(consent)', 'skill(user)']),
    level: 'user',
    condition: '必须由用户发送 /技能名；任务授权、模型参数和 skillConsent 字段都不能代替。',
    note: '高影响技能不因模型调用降级；用户调用记录来自宿主事件。',
    compensation: '技能级同意与任务授权分离。',
  }),
])

const READ_TOOLS = new Set(['read', 'read_image', 'glob', 'grep', 'ls', 'list_directory'])
const NETWORK_TOOLS = new Set(['web_search', 'web_fetch', 'web', 'search', 'fetch'])
const GUIDE_READ_TOOLS = new Set(['guide_brief', 'guide_next', 'guide_probe'])
const WRITE_TOOLS = new Set(['write', 'edit', 'apply_patch'])
const SHELL_TOOLS = new Set(['pwsh', 'bash'])
const OPENSPEC_READ_ACTIONS = new Set(['doctor', 'status', 'instructions', 'validate'])
const OPENSPEC_PLAN_ACTIONS = new Set(['init', 'create', 'archive'])

function outcome(level, operation, reason, extra = {}) {
  return { level, operation, reason, ...extra }
}

function failClosed(tool) {
  return outcome('user', 'unknown',
    `GUIDE_UNSUPPORTED_TOOL: ${tool || '未知工具'} 不在指导模式受控工具面内；未知能力失败关闭，不产生授权`,
    { supported: false })
}

/**
 * Look up the policy level for one model tool call.
 *
 * @param {string} name tool name.
 * @param {object} [args] tool arguments (only sub-actions are inspected).
 * @param {{networkRead?: 'auto'|'off'}} [context] resolved config facts the caller already knows.
 * @returns {{level: 'auto'|'plan'|'verify'|'execute'|'user', operation: string, reason: string, supported?: boolean}}
 */
export function permissionOfTool(name, args = {}, context = {}) {
  const tool = typeof name === 'string' ? name.trim() : ''
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  const env = context && typeof context === 'object' ? context : {}
  if (tool === '') return failClosed('')

  if (NETWORK_TOOLS.has(tool)) {
    if (env.networkRead === 'off') {
      return outcome('user', 'network.read',
        'networkRead=off：守卫返回 GUIDE_NETWORK_DISABLED；需要用户修改配置，模型不能自行开启')
    }
    return outcome('auto', 'network.read',
      '只读网络读取默认自主；敏感项目应设 networkRead=off（只读仍可能外带数据）')
  }
  if (READ_TOOLS.has(tool)) return outcome('auto', 'read', '只读工具；discuss 即可用')
  if (tool === 'guide_repo') {
    return outcome('auto', 'repo.read',
      '只读仓库查询（第 13 个只读工具）：固定 status/diff/log/show，不写项目、不执行命令、不产生授权')
  }
  if (tool === 'ask_user_question') {
    return outcome('auto', 'ask',
      '只做决策引导；答案、跳过、超时都不产生 grant；宿主对 live 子会话返回 DELEGATED_CALLER，当前用普通聊天提问')
  }
  if (tool === 'guide_ask') {
    return outcome('auto', 'ask.bridge',
      '只读桥：把问题挂起给用户回答；答案只是输入，不产生 grant；checkpoint 需要当前 execute 授权且只能撤权')
  }
  if (tool === 'guide_propose') {
    return outcome('auto', 'propose',
      '只写一条运行时提案；不是授权，也不改变模式；用户点击后仍由命令产生 grant')
  }
  if (tool === 'guide_mode') {
    const action = input.to ?? ''
    if (['discuss', 'plan', 'verify', 'execute'].includes(action)) {
      return outcome('auto', 'mode.delegated',
        '只消费用户的 standing 委托；只能 discuss↔委托原 scope，不能创建、升级或跨级切换；换项/范围变化/暂停/归档即失效')
    }
    return failClosed(`guide_mode(${String(action)})`)
  }
  if (GUIDE_READ_TOOLS.has(tool)) {
    return outcome('auto', tool, '只读指导视图；不改变权限、项目状态或验收结论')
  }
  if (tool === 'guide_control') {
    const action = input.action ?? ''
    if (action === 'status') return outcome('auto', 'guide_control.status', '只读状态；不改变模式或授权')
    if (action === 'pause') {
      return outcome('auto', 'guide_control.pause', '模型可自我暂停；不能自我恢复，resume 必须由用户命令触发')
    }
    return failClosed(`guide_control(${String(action)})`)
  }
  if (tool === 'guide_prepare') {
    const action = input.action ?? ''
    if (action === 'load') return skillLoadPolicy(input.skillName)
    if (action === 'prepare' || action === 'handoff' || action === 'context') {
      return outcome('auto', `guide_prepare.${action}`, '准备/交接/上下文只读或只记录准备状态；不授予写入或执行')
    }
    return outcome('auto', 'guide_prepare', '技能与上下文准备；加载仍服从技能分档')
  }
  if (tool === 'guide_update') {
    return outcome('plan', 'guide_update',
      '必须 plan 或 execute 授权；record_observation/add_decision 同样需要，不能因为 ask 回答过就写')
  }
  if (tool === 'guide_check') {
    const kind = input.kind
    if (kind === 'file') {
      return outcome('auto', 'guide_check.file',
        '只读文件核查：工作区内相对路径，≤2 MiB，敏感文件名在读取前拒绝；discuss 可用')
    }
    if (kind === 'node-test' || kind === 'npm-test') {
      return outcome('verify', 'guide_check.test', '必须 verify 或 execute 授权；只运行已绑定验收的测试；verify 下不能写代码或跑任意 shell')
    }
    return outcome('user', 'guide_check.unknown',
      '只有 file/node-test/npm-test 有固定权限；其他参数由工具拒绝，不产生自动权限', { supported: false })
  }
  if (tool === 'guide_openspec') {
    const action = input.action ?? ''
    if (OPENSPEC_READ_ACTIONS.has(action)) {
      return outcome('auto', 'guide_openspec.read', '只读 OpenSpec 查询；不写项目或变更')
    }
    if (action === 'archive') {
      return outcome('plan', 'openspec.archive',
        '必须 plan 或 execute 授权，且 guide_verify 验收通过、任务全部完成、validate --strict 通过')
    }
    if (OPENSPEC_PLAN_ACTIONS.has(action)) {
      return outcome('plan', 'openspec.change', '必须 plan 或 execute 授权；勾选任务不能代替验收')
    }
    return failClosed(`guide_openspec(${String(action)})`)
  }
  if (tool === 'guide_verify') {
    return outcome('plan', 'guide_verify', '必须 plan 或 execute 授权；只汇总当前有效证据')
  }
  if (WRITE_TOOLS.has(tool)) {
    if (tool === 'apply_patch') {
      return outcome('user', 'file.write',
        'GUIDE_PATCH_UNSUPPORTED: 本版不支持 apply_patch（多文件补丁）；任何模式都拒绝，请使用 write/edit',
        { supported: false })
    }
    return outcome('plan', 'file.write',
      'plan 只允许 openspec/、_bmad-output/；写代码需 execute；工作区内且 realpath 不越界；.guide/、.git/ 受保护')
  }
  if (SHELL_TOOLS.has(tool)) {
    return outcome('execute', 'shell',
      '必须 execute 授权；命令内容不受插件逐条解析，宿主沙箱与审批独立生效')
  }
  if (tool === 'skill') return skillLoadPolicy(input.name)
  return failClosed(tool)
}

function skillLoadPolicy(skillName) {
  const name = typeof skillName === 'string' ? skillName.trim() : ''
  if (name === '') {
    return outcome('auto', 'skill.load', '先选技能；实际分档由技能目录与用户调用记录决定，不授予任务权限')
  }
  if (USER_SKILLS.includes(name) || CONSENT_SKILLS.includes(name)) {
    return outcome('user', 'skill.load',
      `技能 ${name} 属于 consent/user 分档；必须用户发送 /${name}，模型参数与任务授权不能代替`)
  }
  return outcome('auto', 'skill.load',
    `技能 ${name} 按技能分档加载；auto 档可自动加载，有副作用仍需对应工作项授权`)
}

/** Compact rows for `guide_control(status)`; conditions stay in docs/tests. */
export function matrixSummary() {
  return PERMISSION_MATRIX.map(row => ({
    category: row.category,
    level: row.level,
    operations: [...row.operations],
  }))
}

/** Compact model-facing rendering used by `guide_control(status)`. */
export function renderMatrixSummary(rows = matrixSummary()) {
  const legend = '权限分层（auto=模型可自主；plan=规划授权；verify=验证授权；execute=执行授权；user=仅用户命令/点击）：'
  return [legend, ...rows.map(row => `${row.category}［${row.level}］${row.operations.join('、')}`)].join('\n')
}
