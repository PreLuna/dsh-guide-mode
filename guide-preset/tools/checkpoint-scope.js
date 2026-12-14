/** The card and the guard must agree on the exact action. Runtime records
 * retain only hashes, not a second copy of terminal arguments. */
import { lstatSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { digest } from '../runtime.js'

const invisible = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u
// Reject common inline credentials before showing a card. This is not a
// general-purpose secret scanner. Never put credentials in a tool argument.
const credentials = /(?:https?:\/\/[^/\s]+:[^/\s]+@|\bbearer\s+\S+|(?:password|passwd|api[-_]?key|token|secret)\s*(?:[:=]\s*|\s+)\S+|(?:gh[pousr]_|sk-)[a-z0-9_-]{16,})/i
const actionHelp = 'GUIDE_CHECKPOINT_ACTIONS: 委托执行需重新发 guide_ask(kind=checkpoint)，actions 填 1–12 项，如 [{"tool":"edit","path":"说明.md"},{"tool":"pwsh","command":"npm test"}]'

export const actionsSchema = {
  type: 'array',
  description: '仅委托执行检查点必填。逐项列出 write/edit 的工作区相对路径，或 pwsh/bash 的确切单行命令。禁止包含凭据。',
  items: { type: 'object', additionalProperties: false, properties: {
    tool: { type: 'string', enum: ['write', 'edit', 'pwsh', 'bash'], required: true },
    path: { type: 'string' },
    command: { type: 'string' },
  } },
}

function plain(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value && !invisible.test(value)
}

function localPath(cwd, path) {
  if (!plain(path)) return null
  const normalized = relative(cwd, resolve(cwd, path))
  if (!normalized || isAbsolute(normalized)) return null
  const parts = normalized.split(sep)
  let probe = cwd
  for (const part of parts) {
    if (['.git', '.guide'].includes(part.toLowerCase()) || /[:*?\\]|[. ]$/u.test(part)) return null
    // A symlink swapped in after approval must not turn one displayed
    // file into a different target, even inside the same workspace.
    probe = resolve(probe, part)
    try {
      const stat = lstatSync(probe, { throwIfNoEntry: false })
      if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1)) return null
    } catch { return null }
  }
  return parts.join('/')
}

/** One action may be repeated within this turn. File content is not frozen.
 * Matching a shell invocation does not constrain what its subprocesses do. */
export function prepareScope(cwd, workItemId, question, actions) {
  if (!Array.isArray(actions) || actions.length < 1 || actions.length > 12) throw new Error(actionHelp)
  if (!plain(question) || credentials.test(question)) throw new Error('GUIDE_CHECKPOINT_ACTIONS: 请用一句不含凭据的单行文字说明目的')
  const rows = []
  const hashes = []
  for (const action of actions) {
    const tool = action?.tool
    const shell = tool === 'pwsh' || tool === 'bash'
    if (!shell && tool !== 'write' && tool !== 'edit') throw new Error(actionHelp)
    const key = shell ? 'command' : 'path'
    if (Object.keys(action).some(k => k !== 'tool' && k !== key)) throw new Error(actionHelp)
    const value = action[key]
    if (!plain(value) || credentials.test(value)) throw new Error('GUIDE_CHECKPOINT_ACTIONS: 路径或命令须为单行且不含凭据、隐藏字符或首尾空格')
    const target = shell ? value : localPath(cwd, value)
    if (!target || (!shell && (isAbsolute(value) || value.replaceAll('\\', '/') !== target))) {
      throw new Error('GUIDE_CHECKPOINT_ACTIONS: 请提供工作区内的具体相对文件路径，去掉通配符、盘符及 . 或 .. 路径段')
    }
    hashes.push(digest([resolve(cwd), tool, target]))
    const label = shell ? tool : tool === 'write' ? '写入或覆盖' : '编辑'
    rows.push('• ' + label + '  ' + target)
  }
  const text = [
    workItemId + ' · 本轮可重复调用以下操作',
    ...rows,
    '文件只核对路径和操作，不核对内容。命令按原文核对，仍可影响其他文件或网络。绑定测试等指导工具按各自权限执行。',
    '指导说明　' + question,
  ].join('\n')
  if (text.length > 2000) throw new Error('GUIDE_CHECKPOINT_ACTIONS: 检查点超过 2000 字符，请分批确认')
  return { text, hashes }
}

export function matchesScope(checkpoint, cwd, tool, args = {}) {
  if (!Array.isArray(checkpoint?.actions)) return false
  const shell = tool === 'pwsh' || tool === 'bash'
  if (shell) {
    // Do not allow the same command with a substituted execution context.
    if (args.env != null || args.environment != null || args.run_in_background === true) return false
    for (const path of [args.cwd, args.workdir]) {
      if (path != null && (typeof path !== 'string' || resolve(cwd, path) !== resolve(cwd))) return false
    }
  }
  const target = shell ? args.command : localPath(cwd, args.file_path ?? args.path)
  return plain(target) && checkpoint.actions.includes(digest([resolve(cwd), tool, target]))
}
