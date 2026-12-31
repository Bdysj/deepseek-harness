---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-31-compaction-effort

[English](2026-12-31-compaction-effort.md) | 中文

## 概述

记录生成压缩摘要所用的可选推理强度。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-31-compaction-effort
baseline: false
changes:
  - root: "event:compaction/summary"
    previous: "2026-09-16-session-format-v4"
    after: "8cd2f19c03f77ae26dcd90dd62951c19d425a1a88f6695ff51372b7e9c117747"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

新版仍可读取没有推理强度的 V4 摘要。旧版回放时使用已保存的摘要和替换消息，可以忽略新增字段。宿主可根据请求头和助手消息重建路由投影。

<a id="verification"></a>
## 验证

运行 `pnpm exec vitest run packages/compaction/compaction-basic/tests packages/llm/llm-pi-ai/tests/adapter.spec.ts packages/llm/llm-pi-ai/tests/in-flight.spec.ts packages/llm/llm-pi-ai/tests/conversation-updates.spec.ts`，304 项测试全部通过。

<a id="dev-note"></a>
## 开发备注

无。
