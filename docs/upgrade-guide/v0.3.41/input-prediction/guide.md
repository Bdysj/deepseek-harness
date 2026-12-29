---
kind: upgrade-guide
description: "Input prediction requires an explicit model and retires local templates and pinned replies."
---

# Choose a prediction model

English | [中文](guide.zh.md)

## Change

Input prediction no longer offers local rules, local-first mode or pinned replies. Existing model selections and reasoning levels carry over. Local-only profiles and profiles without a selected model start with prediction disabled. Optional learning now applies within a workspace on this device.

## Migration

1. Open **Settings → Models → Input prediction**. Leave it off to avoid prediction charges.
2. To receive suggestions, enable prediction, choose a model and a supported reasoning level if available, then save. Check **Learn my writing style** if you want local personalization.
3. Finish a new exchange and leave the input empty. Check the last prediction outcome in the advanced settings. Press Tab to insert a suggestion and Esc to dismiss one.
