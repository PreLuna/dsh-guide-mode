# guide-engine · 项目简报的核心逻辑

这里负责判断工作项和证据意味着什么。读文件、取时间、运行测试由调用方处理。因此可以在没有 DSH 的环境里复现一次状态转换，也能在同样输入下重跑比较。

## 读一份最小的简报

在仓库根目录运行下面的命令。它使用固定的测试样本，不会打开你的项目记录。

```powershell
node --input-type=module -e "import {readFileSync} from 'node:fs'; import {parseDocument,validateState} from './guide-engine/core/index.js'; const {state}=parseDocument(readFileSync('./guide-engine/test-fixtures/project-v2.md','utf8')); console.log(validateState(state).ok,state.workItems[0].id)"
```

预期输出 `true W1`。这说明简报可解析、状态通过校验，第一项编号为 W1。要判断 W1 是否通过验收，还要检查它的条目和证据。

## 改动定位

- 读不进文件，先看 [state.js](core/state.js) 中的解析、校验和渲染。字段迁移与条目判定在 [contract.js](core/contract.js)。
- 两人同时修改简报，查看 [merge.js](core/merge.js) 如何用共同版本、当前修改和最新记录合并并记录冲突。
- 进度正确但推荐不合理，查看 [next.js](core/next.js) 的候选选择和 [freshness.js](core/freshness.js) 的依据检查。技能适配由 [skill-effects.js](core/skill-effects.js) 和 [skill-policy.js](core/skill-policy.js) 共同决定。

## 修改后同步

核心随指导预设一起打包。维护 `core/` 下的源文件，避免直接编辑生成的 `guide-preset/engine/` 副本。

```powershell
npm run engine:sync
npm run engine:check
node --test guide-engine/test/integration.test.mjs guide-engine/test/state.test.mjs
```

完整的数据写入路径见[实现原理](../docs/ARCHITECTURE.md)。
