# guide-shield · 处理指导结束后的迟到通知

指导对话已经结束，主会话却突然收到一条以 `Background subagent` 开头的结算消息。此时子会话可能已离开在线列表，单查当前成员未必还能判断这条消息来自谁。

## 怎样识别一条通知

[shield.js](shield.js) 在父代理的 `followup`、`steer` 和 `inject` 入口检查投递。带来源标记时先核对 `subagent-settled` 和发送者会话编号。来源明确是普通用户时，即使正文里引用了相同提示也应正常交付。

缺少发送者信息时，才检查首个文本块的结算前缀以及可验证的身份。[identity.js](identity.js) 保存短期身份提示和按父对象区分的一次性结算记录。默认上限为 128，保留时间为 10 分钟。它们只存在于当前进程，重启后不能依靠这些记录追溯旧消息。

## 调试顺序

1. 在面板状态中查 `settlementShield.mode` 和 `inject`。出现 `partial` 时，确认实际投递走的是哪个入口。
2. 对照相同父对象、不同子会话的消息，检查普通任务的结果仍然送达。
3. 核对是面板刷新还是防护服务本身卸载。两者独立，防护服务卸载后原方法应继续工作。

测试位于仓库的面板测试目录，从根目录运行 `node --test guide-panel/test/shield.test.mjs guide-panel/test/identity.test.mjs`。更多排查步骤见[故障排查](../docs/TROUBLESHOOTING.md)。
