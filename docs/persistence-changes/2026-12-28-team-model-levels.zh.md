---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-28-team-model-levels

[English](2026-12-28-team-model-levels.md) | 中文

## 概述

在模型选择事件中可选记录团队档位、原档位、选择来源及配置版本。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-28-team-model-levels
baseline: false
changes:
  - root: "event:model/selection"
    previous: "2026-09-11-initial"
    after: "a600dceddf79e67a617c1b3a3d038c4f98edafcaee266ff46c742c19a7b7c5e1"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

旧读者继续使用完整的提供商、模型和推理强度。新读者接受缺少档位信息的事件，此时隐藏档位。准备推理请求前会移除调度信息。

<a id="verification"></a>
## 验证

团队消息测试恢复已保存的子会话，分配新档位，并从 JSONL 读取两次选择。同一套测试也覆盖普通消息。

<a id="dev-note"></a>
## 开发备注

无。
