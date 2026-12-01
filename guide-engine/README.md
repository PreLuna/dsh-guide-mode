# guide-engine（纯核心）

`@local/dsh-guide-engine` 的纯核心：解析/校验/渲染 `.guide/PROJECT.md`、三向合并、下一步选择、依据新鲜度、技能分档。

**边界**：`core/` 不 import `@deepseek-ai/*`，不做 IO、不取时间、不取随机；`now`、`writerId`、文件 hash 都由适配层传入。这样核心可以单测、回放，也能在 profile bundle 里安全加载。

当前公开项目 schema 与模型工具契约均为 2，详见 [GUIDE-STATE](../docs/GUIDE-STATE.md)。核心中的旧授权/证据/技能写分支为内部兼容实现，不等于模型拥有这些公开入口。问题与归因统一见 [ISSUE-REVIEW](../docs/ISSUE-REVIEW.md)，本轮只整理文档。

## 文件

| 文件 | 作用 |
|---|---|
| `core/state.js` | `parseDocument` / `validateState` / `assertValidState` / `renderDocument`；`basis.observedThrough` 区分事实覆盖与保存时间 |
| `core/contract.js` | 结构化验收条目、检查绑定、证据覆盖与逐条结果计算 |
| `core/merge.js` | `applyUpdate` / `mergeStates`（版本 + 三向合并 + `conflicts[]` + `needs-review`；`set_authorization` / `record_skill`） |
| `core/next.js` | `evaluateCandidates` / `rankCandidates` / `selectNext`（资格过滤；`needsSetup` / `needsConditions` / `paused` / `conclude`） |
| `core/freshness.js` | `computeFreshness` / `markStale`（证据 hash、`stale`、`coverage`；基于 `observedThrough`） |
| `core/skill-policy.js` | `classifySkill` / `buildCommand`（availability / permission / fit / authorization；技能同意 once/standing） |
| `test/` | Node 内置测试；数量与通过范围以对应轮次测试记录为准 |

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
- [guide-preset](../guide-preset/README.md) 当前为九个指导工具、状态块、宿主守卫及受控读写，core 的同步副本用于安装包；guide 技能源在 `guide-preset/skill/SKILL.md`。工具数与核心内部 action 数不是同一概念。
- 本地 1.4.7 包已冷安装并核对；正常 manager 发布组合尚未纳入新适配层。W8 技术结论保留，W5 用户体验已收尾、项目 done，尚无对应 guide_verify 汇总，不再写 deferred。证据范围见 [测试记录](../docs/INTEGRATION-TEST.md)。
- 契约见 `../docs/GUIDE-STATE.md`；流程见 `../docs/GUIDE-FLOW.md`；项目状态见 `../.guide/PROJECT.md`。
