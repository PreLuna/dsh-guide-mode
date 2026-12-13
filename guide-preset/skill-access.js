/** Model-side skill body access: loaded skills may be read; unreviewed ones are not. */

import { posix } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const loaded = new WeakMap()

/**
 * Canonical comparison form: forward slashes, no repeated separators, resolved
 * `.`/`..`, lowercase, no trailing slash. Symlinks are not resolved here.
 */
const normalize = value => {
  const text = String(value).replaceAll('\\', '/').replace(/\/+/g, '/')
  return posix.normalize(text).toLowerCase().replace(/\/+$/, '')
}

// The preset's own vendored skills are a skill root even in a source checkout
// where they are not under node_modules.
const PLUGIN_SKILLS_ROOT = normalize(fileURLToPath(new URL('./skills/', import.meta.url)))

const PROTECTED_ROOTS = Object.freeze([
  normalize(`${homedir()}/.dsh`),
  normalize(`${homedir()}/.agents`),
  PLUGIN_SKILLS_ROOT,
  ...(typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== '' ? [normalize(process.env.DSH_HOME)] : []),
  ...(typeof process.env.DSH_PROFILE_DIR === 'string' && process.env.DSH_PROFILE_DIR.trim() !== ''
    ? [normalize(`${process.env.DSH_PROFILE_DIR}/node_modules`)] : []),
])

const SKILL_ROOTS = Object.freeze([
  /(^|\/)\.dsh(\/[^/]+)*\/skills(\/|$)/,
  /(^|\/)\.agents(\/[^/]+)*\/skills(\/|$)/,
  /(^|\/)node_modules\/(@[^/]+\/)?[^/]+\/skills(\/|$)/,
])

/**
 * Whether a raw file path looks like a skill body or a resource under a skill
 * root. Used for direct `read` targets.
 * @param {unknown} raw
 * @returns {boolean}
 */
export function isSkillPath(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return false
  const value = normalize(raw)
  if (value.endsWith('/skill.md') || value.endsWith('/skill.yaml') || value.endsWith('/skill.yml')) return true
  if (value === PLUGIN_SKILLS_ROOT || value.startsWith(`${PLUGIN_SKILLS_ROOT}/`)) return true
  return SKILL_ROOTS.some((pattern) => pattern.test(value))
}

/**
 * Whether a `glob`/`grep` search root can reach protected skill content. This
 * includes ancestors of protected roots (`~`, `C:`) so a broad search cannot
 * side-step the per-file check.
 * @param {unknown} raw
 * @returns {boolean}
 */
export function isProtectedSearchRoot(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return false
  const value = normalize(raw)
  if (isSkillPath(value)) return true
  const segments = value.split('/')
  // A search rooted at any DSH/agents directory (project or user) or at a
  // node_modules directory can reach bundled/user skill bodies.
  if (segments.includes('.dsh') || segments.includes('.agents') || segments.includes('node_modules')) return true
  return PROTECTED_ROOTS.some((root) => value === root || root.startsWith(`${value}/`) || value.startsWith(`${root}/`))
}

function covers(candidate, target) {
  return target === candidate || target.startsWith(`${candidate}/`)
}

/**
 * Remember that this session loaded a skill through guide_prepare. Directory
 * bundles make their directory readable (references/scripts); a flat
 * `<name>.md` skill makes only that file readable.
 */
export function markLoadedSkill(session, skillPath) {
  if (!session || typeof skillPath !== 'string' || skillPath.trim() === '') return
  const value = normalize(skillPath)
  const dir = value.slice(0, value.lastIndexOf('/'))
  const base = value.slice(value.lastIndexOf('/') + 1)
  const entry = loaded.get(session) ?? new Set()
  entry.add(value)
  if (dir !== '' && (base === 'skill.md' || base === 'skill.yaml' || base === 'skill.yml')) entry.add(dir)
  loaded.set(session, entry)
}

/** Whether the target is the loaded skill itself or a resource under it. */
export function loadedSkillCovers(session, raw) {
  if (!session || typeof raw !== 'string' || raw.trim() === '') return false
  const value = normalize(raw)
  const entry = loaded.get(session)
  if (!entry) return false
  for (const candidate of entry) if (covers(candidate, value)) return true
  return false
}
