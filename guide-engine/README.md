# guide-engine（纯核心）

`@local/dsh-guide-engine` 的纯核心：解析/校验/渲染 `.guide/PROJECT.md`、三向合并、下一步选择、依据新鲜度、技能分档。

**边界**：`core/` 不 import `@deepseek-ai/*`，不做 IO、不取时间、不取随机；`now`、`writerId`、文件 hash 都由适配层传入。这样核心可以单测、回放，也能在 profile bundle 里安全加载。

## 文件

| 文件 | 作用 |
|---|---|
| `core/state.js` | `parseDocument` / `validateState` / `assertValidState` / `renderDocument`；`basis.observedThrough` 区分事实覆盖与保存时间 |
| `core/merge.js` | `applyUpdate` / `mergeStates`（版本 + 三向合并 + `conflicts[]` + `needs-review`；`set_authorization` / `record_skill`） |
| `core/next.js` | `evaluateCandidates` / `rankCandidates` / `selectNext`（资格过滤；`needsSetup` / `needsConditions` / `paused` / `conclude`） |
| `core/freshness.js` | `computeFreshness` / `markStale`（证据 hash、`stale`、`coverage`；基于 `observedThrough`） |
| `core/skill-policy.js` | `classifySkill` / `buildCommand`（availability / permission / fit / authorization；技能同意 once/standing） |
| `test/` | Node 内置测试（69 个） |

## 使用

```js
import { parseDocument, validateState, selectNext, applyUpdate } from '@local/dsh-guide-engine'

const { state } = parseDocument(readFileSync('.guide/PROJECT.md', 'utf8'))
assert(validateState(state).ok)

const result = selectNext(state)
const next = applyUpdate(state, {
  action: 'add_evidence',
  payload: { id: 'W2', evidence: { kind: 'command', ref: 'npm test', at: now } },
}, { now, writerId: 'guide:session-...' })
```

## 测试

```powershell
cd guide-engine
node --test --test-isolation=none
```

## 当前状态

- 已实现：解析/校验/渲染、`applyUpdate`、三向合并（冲突/完成标准变化标 `needs-review`）、资格优先的下一步与四种“无可行动项”分支、新鲜度、技能四维分档、技能同意范围、`skillEvents`（含 `requested`/`failed`）、授权记录。
- 适配层已放进 [guide-preset](../guide-preset/README.md)：4 个工具、`systemPrompt.context` 状态块、`ctx.fs` 读写/版本冲突重读合并、`ctx.skills` 查询；`guide` skill 源在 `guide-preset/skill/SKILL.md`，适配层 + 冷启动/手动失败验收测试 19 个通过。
- 还没做：真机重启/重新挂载 preset 后的完整流程验收（当前按 2026-11-26 修订范围：场景 1/2 历史证据、场景 3/4 真机验收、场景 5 延期）；manager/release 打包验证；已安装 profile 的旧缓存包不会自动包含本次适配层。
- 规格见 `../docs/GUIDE-PROJECT-TEMPLATE.md`；流程见 `../docs/GUIDE-FLOW.md`；项目状态见 `../.guide/PROJECT.md`。
