---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-28-team-model-levels

English | [中文](2026-12-28-team-model-levels.zh.md)

## Summary

Records an optional team level, prior level, selection source and settings revision on a model selection.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Older readers use the complete provider, model and effort as before. New readers accept a missing routing field and show no level. The agent strips routing metadata before preparing inference requests.

<a id="verification"></a>
## Verification

The team messaging test reopens a stored child, assigns a different level and reads both selections from JSONL. The same suite covers ordinary messages without routing.

<a id="dev-note"></a>
## Dev Note

None.
