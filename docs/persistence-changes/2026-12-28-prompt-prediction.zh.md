---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-28-prompt-prediction

[English](2026-12-28-prompt-prediction.md) | 中文

## 概述

输入预测在调用指定模型前记录辅助请求。本地建议和未发送的补全文本不写入会话。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-28-prompt-prediction
baseline: false
changes:
  - root: "event:session/prompt-prediction-request"
    previous: null
    after: "b4e08705ee53163b782f6a6eb9f0275314455ac4392d376b6d4d9cdb23a736a1"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

现有 V4 会话无需转换。新增 session/prompt-prediction-request 类型只记录辅助请求，不修改对话内容。无法识别此必需事件的旧版读取器会拒绝该会话。新版读取器保留请求记录，不将其作为对话消息。

<a id="verification"></a>
## 验证

对照生成的事件目录和已知事件集合，验证显式指定的辅助模型路由以及本地预测不会产生模型请求。

<a id="dev-note"></a>
## 开发备注

无。
