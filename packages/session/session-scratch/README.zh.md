---
description: "每个 Session 私有的过程文件目录，随 Session 一起删除，供组合 Session 删除功能的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-session-scratch

[English](README.md) | 中文

## 概述

`dsh-session-scratch` 为每个 Session 提供一个私有目录，存放只为得到结果而产生的文件，例如辅助脚本、处理中的图片、转换出的副本和日志。插件告诉模型把这类文件放在这里，只把结果写入用户的文件夹。该目录位于所有项目之外，因此删除 Session 时可以直接删除它，不需要读取或判断用户自己的文件。`dsh-web-app` bundle 挂载本插件。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在包含 `@deepseek-ai/dsh-fs`、`@deepseek-ai/dsh-sandbox-policy`、`@deepseek-ai/dsh-system-prompt` 与 `@deepseek-ai/dsh-working-directory` 提供方的组合中挂载此插件。只有同时挂载 `@deepseek-ai/dsh-workspace` 时目录才会被删除，因为 Session 删除由它的注册表执行。

```yaml
- name: '@deepseek-ai/dsh-session-scratch'
```

`root` 选择存放各 Session 子目录的目录；省略时使用 Harness 主目录下的 `cache/session-scratch`。开头的 `~` 会被展开。

`ctx.sessionScratch.directoryOf(sessionId)` 返回某个 Session 的目录，无论它是否存在。`ctx.sessionScratch.measure(sessionIds, signal)` 统计若干 Session 目录中的文件数与总大小，不跟随符号链接；删除确认框显示的就是这个数字。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节解释插件的设计；可观察行为见[使用本包](#use-this-package)。

### 设计理念

目录名由 Session id 的哈希得出，因此删除时无需任何记录就能找到它，重启之后也一样。插件在创建 Session 的 Agent（智能体）时创建目录，并在每次提示词组装之前再次创建，因为命令可能已经删除了它，而沙箱拒绝不存在的目录。插件用 `ctx.sandboxPolicy.registerWritableRoot` 登记该目录，使其在 `workspace-write` 下可写，并在 Agent 释放时撤销登记。目录无法创建时，Session 在没有该目录的情况下运行，模型不会得知它，日志记录一条警告。

收到 `workspace/session-deleting` 时，插件删除每个被删 Session 的目录。无法删除的目录通过 `retain` 上报并展示给用户；删除本身继续进行。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`ctx.sessionScratch` 服务、上下文条目与删除监听器 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

包级约定不够用时阅读以下页面。

- [`dsh-workspace`](../../workspace/workspace/README.zh.md)——Session 删除及其资源拥有方处理的事件。
- [`dsh-sandbox-policy`](../../sandbox/sandbox-policy/README.zh.md)——按 Session 登记的可写根目录。
- [Session 删除决策](../../../.agents/notes/implemented/architecture/2026-12-16-session-deletion.zh.md)——为什么绝不删除用户文件夹中的文件。
- [Session 包地图](../README.zh.md)——相邻的持久化与投影包。

-----

<a id="model-experience"></a>
## 模型体验

### 临时目录上下文

#### 模型看到的内容

Session 拥有临时目录的每个 Agent 都有一条可选的运行时上下文。`<path>` 使用 JSON 引号且从不插值。Session 在执行主机上工作，或其文件工具运行在另一台机器上时，该目录在那里不存在，因此没有这一条。

##### 运行时上下文文本

```markdown
Scratch directory of this Session: "<path>". Put files that are only a means to the result there, such as helper scripts, images you work from, converted copies, and logs. Write to the user's folder only files that belong to the result, including anything the user asks to keep. Deleting the Session deletes the scratch directory, so copy what the user needs out of it before you finish.
```

#### Token 影响

每份运行时上下文快照中约 90 个 token。Session 停留在同一主机时文本不变，因此它自身不会给后续请求增加内容。

#### KV Cache 影响

该文本不进入系统提示词，因此缓存的前缀在任何 Session 下都相同；值变化时会在保留的历史之后追加一份运行时上下文快照。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **只是引导，不是强制**：模型仍可能把过程文件写入用户的文件夹。这类文件没有记录，删除 Session 时会留在原处。
- **只有删除 Session 才会删除目录**：已归档的 Session 保留其目录，也没有时间或大小限制。
- **执行主机上的 Session 没有临时目录**：在该主机上运行的命令得不到临时目录。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
