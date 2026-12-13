## Why

读者需要知道列表顺序是否与记录顺序一致。把已通过测试的行为写进规格，防止将来的排序改动破坏约定。

## What Changes

- 记录已有的列表顺序和显示格式，不修改业务代码。

## Capabilities

### New Capabilities
- `notes-order`: 读书笔记按输入顺序显示。

### Modified Capabilities

无。

## Impact

涉及 src/notes.js 的 listNotes 及 test/notes.test.mjs 中的顺序测试。
