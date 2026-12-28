---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-28-prompt-prediction

English | [中文](2026-12-28-prompt-prediction.zh.md)

## Summary

An optional model-backed composer suggestion records the auxiliary request before dispatch. Local suggestions and unsent completions add no events.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Existing V4 sessions need no conversion. The new session/prompt-prediction-request discriminator identifies one log-only auxiliary request with no surface operation. Older readers that do not know the required event refuse the session. New readers retain the request without treating it as a conversation message.

<a id="verification"></a>
## Verification

Compare the generated event catalog and known-event set. Exercise an explicit auxiliary route and verify that a completed local suggestion adds no model request.

<a id="dev-note"></a>
## Dev Note

None.
