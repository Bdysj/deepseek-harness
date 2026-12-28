---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-28-subagent-level-reason

[English](2026-12-28-subagent-level-reason.md) | 中文

## 概述

子智能体的模型档位可附带一条简短的任务依据。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-28-subagent-level-reason
baseline: false
changes:
  - root: "event:model/selection"
    previous: "2026-12-28-team-model-levels"
    after: "5900c848ae74ebca4f4e25299430a942c887e4c575e44220327c43a89918bff4"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

新读者接受缺少选档依据的历史记录并留空。旧读者仍按原有提供商、模型和推理强度发起请求。依据只供展示，不改变请求参数。

<a id="verification"></a>
## 验证

委派测试核对保存的依据并拒绝空白或超长输入。续接测试从子会话记录中读取变更后的档位与依据。

<a id="dev-note"></a>
## 开发备注

无。
