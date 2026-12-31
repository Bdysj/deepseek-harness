---
kind: upgrade-guide
description: "桌面对话改用一个原生电脑操作工具，子智能体限制移至模型设置。"
---

# 桌面电脑操作和子智能体设置

[English](guide.md) | 中文

## 变更

Windows 和 macOS 桌面配置现在向对话模型提供 `deepshit_computer_use`。原有桌面提示词中调用 `cua_run_code` 或预览工具 `computer_observe`、`computer_act` 的部分需要更新。侧栏插件页不再单独列出子智能体设置。

## 迁移

1. 将桌面提示词改为使用 `deepshit_computer_use` 的 `action: observe`，下一步操作传入返回的快照和控件编号。打开本地文件夹可以直接用 `open_folder`，检查返回路径和 `verified` 状态。
2. 自定义编程配置如需保留编程接口，在原生提供方设置 `chatControl: false`。
3. 在设置 → 模型中检查递归深度和并行上限。已有的 `subagent.maxDepth` 和 `subagent.maxActiveSubagents` 值会保留。从自定义桌面配置补丁中删除对 `ui-settings-subagent` 卡片的引用。
