# 技能复用与权限

> 2026-12-01 · 保持本机 preset 1.4.7 / guide 5.5，当前为文档整理阶段。专业方法仍按需复用技能；守卫与证据规则不依赖技能正文是否加载。能力取舍归 IR-14，说明问题统一见 [问题汇总](ISSUE-REVIEW.md)，字段见 [当前契约](GUIDE-STATE.md)。

## 三个独立判断

1. 技能是否在宿主真实目录中存在并启用。
2. 技能是否允许模型加载，或需要用户亲自调用。
3. 当前工作项是否适合它、是否已授权相应副作用。

auto 只代表可加载，不表示能改文件。consent/user 以原生用户技能调用记录为准；模型填写 userStarted 或 skillConsent 没有效果，这两个参数已删除。当前按会话的原生调用记录判断，不提供 standing 同意协议。

分类常量及优先级以 [skill-policy.js](../guide-engine/core/skill-policy.js) 为准；高影响清单优先于 frontmatter。被宿主技能管理器停用的技能不可用，不因指导推荐而恢复。

BMAD 受精选名单限制；其他技能并非全部严格白名单，未分类但允许模型调用的技能可能按声明加载并标 review。安装、可见、加载及执行权限分别判断。按问题复用已有技能，不整体搬入提示词，也不因技能内容引入另一套授权、任务清单或强制文档。

本机 handoff 技能默认写临时文件。指导的默认接续优先 guide_prepare(action=handoff) 只读生成带来源的消息，复用原项目与 OpenSpec，不自动加载该技能、不新增 handoff.md。用户明确要使用技能或保存文件时，仍服从当前工具与路径边界。

## 精选 BMAD

固定插件 dsh-bmad-method 0.2.6、运行文件 BMAD 6.12.4。指导只开放：

- bmad-product-brief、bmad-prd：目标与需求。
- bmad-architecture：架构取舍。
- bmad-create-epics-and-stories：需求拆分。
- bmad-correct-course：需求或计划调整。
- bmad-code-review：代码审查。
- bmad-qa-generate-e2e-tests：测试方法。
- bmad-project-context：项目上下文。

采用其专业方法，实际分析按顺序完成；不调用其子代理、自主构建、模块开关或更新工具。具体任务保存在 OpenSpec；专业文档可写入 _bmad-output/。

配置、工作流、记忆通过 guide_prepare(action=context, resource=config/workflow/memory) 使用固定脚本。memory 只能写工作区 _bmad-output/ 下的已存在目录。这些上下文不产生验收回执。

## OpenSpec 与 guide

OpenSpec 2.2.0 及六个技能随 preset 固定提供；CLI 一律经 guide_openspec，不依赖全局 PATH。是否归档由指导的真实验收门禁判断，技能不能自行跳过。

guide 技能源为 [guide-preset/skill/SKILL.md](../guide-preset/skill/SKILL.md)，当前冷安装助手负责备份并同步到用户级目录。正式 manager 发布中的统一安装来源仍属于 R1 收尾，不能把本地安装等同于公开发布完成。

## 记录与表达

技能准备、加载、失败由加载入口自动记录；模型不能调用 record_skill 来自述 executed/verified。加载成功不代表工作完成，工作验收归属于工作项及其标准。

技能负责专业方法；用户语言、每轮必要的少量问题、进度解释由指导统一。用户说没看懂时直接解释，不为了调用解释技能再要求同意。
