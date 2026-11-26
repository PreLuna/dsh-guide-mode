# guide-preset

指导模式的 `guide` persona、四工具适配层和纯核心副本。

## 组成

| 文件 | 作用 |
|---|---|
| `cordis.patch.yml` | 插入 `guide` preset；persona + 工具面 + 状态块 |
| `index.js` | 适配层入口 `guide-engine`，挂载 4 个工具 + `systemPrompt.context` 状态块 |
| `store.js` | `.guide/PROJECT.md` 读/写、版本冲突重读合并、证据 hash、`observedThrough` |
| `state-block.js` | 每轮状态块（目标/当前/建议下一步/waiting/skipped/依据/规则） |
| `tools/guide-*.js` | `guide_brief` / `guide_next` / `guide_prepare` / `guide_update` |
| `engine/` | `guide-engine/core` 的同步副本；`node scripts/sync-guide-engine.mjs --check` 检查漂移 |
| `skill/SKILL.md` | `guide` skill 的仓库源；安装到 `%DSH_HOME%/skills/guide/SKILL.md` |

## 引导流程

八步：依据 → 目标/进度 → 人话说明 → 一个下一动作 → 技能/输入 → 执行/交接 → 检查结果 → 更新进度。

- 先 `guide_brief`，不要凭记忆；`observedThrough` / `evidenceCheckedAt` 分开，保存时间不算事实覆盖。
- `guide_next` 先资格过滤：目标关联、前置条件、可行动性、未知相关性；阻塞/暂缓/未来未知进 waiting，不硬推。
- 冷启动：没有工作项先澄清/拆解，提出草案让用户整体确认。
- `guide_prepare`：availability / permission / fit / authorization 分开；技能同意（once/standing）与任务授权分开；user 技能只给 `/name`。
- `guide_update`：版本 + 三向合并；冲突保持 open；`needs-review`；`requested` / `loaded` / `failed` 分开。
- 技能提供专业方法；用户语言、每轮 1–2 问、进度解释由指导层统一。

详见 `docs/GUIDE-FLOW.md`、`docs/GUIDE-PROJECT-TEMPLATE.md`、`docs/GUIDE-SKILLS.md`。

## 安装与边界

- 由 manager 六组件流程安装 **本包**；适配层随包加载，不再另装组件。
- `guide` skill 仍是用户级外部技能；本包只保留源文件，不自动覆盖用户目录。改动后复制：
  `guide-preset/skill/SKILL.md` → `%DSH_HOME%/skills/guide/SKILL.md`。
- 已安装的 profile 需要重启（或重新挂载 preset）才会加载新的 `guide-engine` 行；已有会话不会热切换。
- 不内置面板 UI；不读父会话后续轮次；不替代 skills manager；不重写技能方法。

## 测试

```powershell
node --test --test-isolation=none guide-preset/test/adapter.test.mjs guide-preset/test/acceptance.test.mjs
node scripts/sync-guide-engine.mjs --check
```

仓库 `npm test` 会自动运行适配层 + 冷启动/手动失败验收测试和 core 副本漂移检查。
