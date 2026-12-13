/** Professional context preparation, separate from evidence checks. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { SELECTED_BMAD } from '../runtime.js'
import { packageRoot, runProgram, safeFile } from '../integrations.js'
export async function bmadContext({ ctx, store, runtime }, args, exec) {
  const record = await store.read(exec)
  if (!record.exists) throw new Error('请先建立项目简报')
  runtime.requireMode(exec, record.state, args.workItemId, 'plan')
  if (!['config', 'workflow', 'memory'].includes(args.resource)) throw new Error('resource 必须为 config/workflow/memory')
  const home = join(process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? process.env.HOME, '.dsh'), 'bmad-method')
  const file = join(home, '_bmad/scripts', args.resource === 'config' ? 'resolve_config.py' : args.resource === 'memory' ? 'memlog.py' : 'resolve_customization.py')
  if (!existsSync(file)) throw new Error('BMAD 运行文件缺失，请先初始化插件')
  if (args.resource === 'workflow' && !SELECTED_BMAD.includes(args.skillName)) throw new Error('只能准备精选 BMAD 技能')
  const program = process.platform === 'win32' ? join(process.env.USERPROFILE, 'bin/uv.exe') : 'uv'
  const argv = ['run', '--offline', '--no-cache', file]
  if (args.resource !== 'memory') argv.push('--project-root', home)
  if (args.resource === 'workflow') argv.push('--skill', join(packageRoot('dsh-bmad-method'), 'skills', args.skillName), '--key', 'workflow')
  if (args.resource === 'memory') {
    if (!args.path?.replaceAll('\\', '/').startsWith('_bmad-output/') || !args.text || !['decision', 'change', 'override', 'assumption', 'event'].includes(args.entryType)) throw new Error('memory 需要 _bmad-output/ 内的目录、entryType 和 text')
    argv.push('append', '--workspace', safeFile(record.cwd, args.path), '--type', args.entryType, '--text', args.text)
  }
  const result = await runProgram(ctx, exec, program, argv)
  return { status: 'context', ok: result.exitCode === 0 && !result.denied && !result.timedOut && !result.aborted && !result.truncated, ...result }
}
