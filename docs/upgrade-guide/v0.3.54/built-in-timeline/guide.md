---
kind: upgrade-guide
description: "Web and Desktop include Timeline and voice input and retire read aloud and reasoning translation."
---

# Timeline and voice input

English | [中文](guide.zh.md)

## Change

Web and Desktop now load Timeline and voice input automatically. New profiles use local speech recognition and reuse existing task lists. Read aloud and reasoning translation have been retired.

## Migration

Existing Timeline and voice preferences remain in your profile. Open Plugins to adjust them. Remove references to the read-aloud and reasoning translation plugins from custom patches and integrations. Standard profiles drop the retired bundle selections on startup. This change does not rewrite saved conversations.
