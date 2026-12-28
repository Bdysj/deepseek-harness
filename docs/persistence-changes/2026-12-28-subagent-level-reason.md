---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-28-subagent-level-reason

English | [中文](2026-12-28-subagent-level-reason.zh.md)

## Summary

Records a brief optional task criterion with a subagent model level.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

New readers accept selections with no reason and leave the explanation empty. Older readers still resolve the same provider, model and effort. The reason is display metadata and does not affect request parameters.

<a id="verification"></a>
## Verification

The delegation test checks the saved criterion and rejects blank or oversized input. The continuation test reads the changed level and reason from the stored child session.

<a id="dev-note"></a>
## Dev Note

None.
