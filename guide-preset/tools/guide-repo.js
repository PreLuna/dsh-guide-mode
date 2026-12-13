/** Read-only git inspection for the guide; never a shell and never a write. */
import { execFileSync } from 'node:child_process'
import { defineTool } from '../define-tool.js'

const OUTPUT_LIMIT = 12000
const REF = /^[A-Za-z0-9._/@^~:-]+$/

function relativePath(raw) {
  if (raw === undefined || raw === '') return null
  const normalized = String(raw).replaceAll('\\', '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.split('/').includes('..')) {
    throw new Error('GUIDE_REPO_PATH: 只能使用工作区内的相对路径')
  }
  return normalized
}

function ref(raw) {
  if (raw === undefined || raw === '') return 'HEAD'
  if (!REF.test(raw) || raw.startsWith('-')) throw new Error('GUIDE_REPO_REF: ref 不合法')
  return raw
}

function git(cwd, args) {
  try {
    const output = execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 2 * 1024 * 1024 })
    const text = output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}\n…（已截断）` : output
    return { ok: true, status: 'read', output: text, truncated: output.length > OUTPUT_LIMIT }
  } catch (error) {
    const status = error.status
    const message = status === 128 ? 'GUIDE_REPO_UNAVAILABLE: 当前目录不是 git 仓库或 git 不可用'
      : `GUIDE_REPO_FAILED: ${String(error.stderr ?? error.message).trim().slice(0, 500)}`
    return { ok: false, status: status === 128 ? 'unavailable' : 'failed', message }
  }
}

export function createRepoTool() {
  return defineTool({
    name: 'guide_repo',
    description: '只读 git 检查：status/diff/log/show。固定子命令、无 shell、无写入；输出截断，不代替测试或验收回执。',
    parameters: {
      action: { type: 'string', enum: ['status', 'diff', 'log', 'show'], required: true },
      path: { type: 'string' },
      ref: { type: 'string' },
      staged: { type: 'boolean' },
      limit: { type: 'integer' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true,
        properties: { ok: { type: 'boolean', required: true }, status: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.message ?? value.output ?? '' }],
    },
    async execute(args, exec) {
      try {
        const cwd = exec.agent.session.header.cwd
        const path = relativePath(args.path)
        let argv
        if (args.action === 'status') {
          argv = ['status', '--short', '--branch']
        } else if (args.action === 'diff') {
          argv = ['diff', '--no-ext-diff', ...(args.staged === true ? ['--cached'] : []), ...(path ? ['--', path] : [])]
        } else if (args.action === 'log') {
          const limit = Number.isInteger(args.limit) ? Math.max(1, Math.min(50, args.limit)) : 20
          argv = ['log', '--oneline', '-n', String(limit), ...(path ? ['--', path] : [])]
        } else if (args.action === 'show') {
          argv = ['show', '--no-ext-diff', '--stat', '--oneline', ref(args.ref), ...(path ? ['--', path] : [])]
        } else {
          throw new Error('GUIDE_REPO_ACTION: 只支持 status/diff/log/show')
        }
        return git(cwd, argv)
      } catch (error) {
        return { ok: false, status: 'rejected', message: `${error.code ?? 'GUIDE_REPO_ERROR'}: ${error.message}` }
      }
    },
  })
}
