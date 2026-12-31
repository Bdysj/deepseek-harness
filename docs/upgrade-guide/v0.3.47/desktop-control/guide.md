---
kind: upgrade-guide
description: "Desktop chats use a single native computer tool and subagent limits move to Models."
---

# Desktop computer use and subagent settings

English | [中文](guide.zh.md)

## Change

Desktop profiles on Windows and macOS now expose `deepshit_computer_use` to the conversation model. Saved desktop prompts that call `cua_run_code` or the preview tools `computer_observe` and `computer_act` need updating. The sidebar Plugins page no longer lists a separate subagent settings card.

## Migration

1. Update desktop prompts to use `deepshit_computer_use` with `action: observe`, then pass the returned snapshot and element reference to the next action. For a local folder, call `open_folder` directly. Check the returned path and `verified` status.
2. For custom program profiles, set `chatControl: false` on the native provider to keep the program interface.
3. Open Settings → Models and check the recursion depth and parallel limit. Existing `subagent.maxDepth` and `subagent.maxActiveSubagents` values stay in place. Remove references to the `ui-settings-subagent` card from custom desktop overlays.
