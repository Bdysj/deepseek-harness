---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-31-compaction-effort

English | [中文](2026-12-31-compaction-effort.zh.md)

## Summary

Records the optional reasoning effort used to generate a compaction summary.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

V4 summaries without a reasoning effort remain readable. Older readers can ignore the added field because replay uses the saved summary and replacement message. The host can rebuild the route projection from request headers and assistant messages.

<a id="verification"></a>
## Verification

All 304 tests passed with `pnpm exec vitest run packages/compaction/compaction-basic/tests packages/llm/llm-pi-ai/tests/adapter.spec.ts packages/llm/llm-pi-ai/tests/in-flight.spec.ts packages/llm/llm-pi-ai/tests/conversation-updates.spec.ts`.

<a id="dev-note"></a>
## Dev Note

None.
