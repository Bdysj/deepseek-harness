# DeepShit Harness

[English](README.md) | 中文

**DeepShit Harness** 是 DeepSeek Harness 的非官方视觉分支。[分支预览版](https://github.com/Bdysj/deepseek-harness/releases) 不是 DeepSeek AI 发布或认可的版本。下文的 `@deepseek-ai` 命令使用上游软件包。

**[桌面版 0.3.56](https://github.com/Bdysj/deepseek-harness/releases/tag/desktop-v0.3.56)** · [Windows x64 下载](https://github.com/Bdysj/deepseek-harness/releases/download/desktop-v0.3.56/Deepshit-Harness-win-x64.exe) · [macOS Apple Silicon 下载](https://github.com/Bdysj/deepseek-harness/releases/download/desktop-v0.3.56/Deepshit-Harness-mac-arm64.dmg)

- 电脑操作在窗口最小化时也能继续，必要时才还原窗口，并在本轮结束后收回。Windows 与 macOS 均支持。
- 新增整屏截图、局部放大、应用菜单、聚焦、拖拽、批量步骤和剪贴板读写。整屏截图只包含已允许的应用，剪贴板每个会话询问一次。
- Windows 由内置组件直接打开文件、文件夹和网址，查找文件并读写剪贴板，不再为每次请求启动 PowerShell。

- 开启团队协作后即可查看时间线。单智能体默认从 3 项任务起显示进度条，6 项起在宽窗口展开面板。可从任务总览进入单个会话查看任务与子智能体。
- 在「设置 → 通用设置 → 数据管理」导入 DeepSeek、Codex、Claude、ChatGPT、部分 Kiro 记录或带角色标题的 Markdown 和文本文件。通用导入仅保留对话文本，文件、工具执行记录与回滚节点不会迁移。
- 点击输入框的麦克风可使用本地普通话、粤语和英语听写。首次使用需下载识别模型，转写进入草稿，可校对后发送。
- Powered by DeepShit 署名插件默认关闭。已移除语音朗读和思考过程翻译。自定义配置请参阅[升级说明](docs/upgrade-guide/v0.3.54/built-in-timeline/guide.zh.md)。

- 编辑历史消息会创建新分支，原对话仍可查看。保留当前文件，或预览后恢复有记录的修改。检测到其他编辑会保护文件。支持撤销上次恢复，无需 GitHub。
- 电脑操作用橙色箭头显示智能体位置。后台操作保留你的指针，前台操作可能使用系统鼠标。新增页面控件定位和动作结果检查。
- 左侧刻度只定位用户提问。悬停预览，点击跳转并高亮半秒。Windows 桌面版的刻度随播放音量变化，悬停时静止。

- 在侧栏的“更多”中打开任务总览，查看需要处理、正在运行和最近结束的对话。两个对话同时活跃 5 秒后，侧栏会自动显示入口。可在通用设置中修改显示方式和触发数量。
- 展开对话可查看子智能体、模型和共享任务。点击具体任务即可返回对应对话。看板复用已有状态，无需额外调用模型。
- 压缩上下文时，如果同一服务商和模型仍支持上次成功回答的推理强度，摘要会沿用该设置，便于复用输入缓存。实际命中率取决于服务商。
- 使用明确配置了 API 密钥的 OpenAI Responses 接口时，继承同一父会话的子智能体可以合并同时发起的相同摘要请求。每个智能体独立保留历史，也可以单独取消。
- Windows 电脑操作支持与桌面应用交互。前台操作可能接管鼠标和键盘。

在分支的 [GitHub 版本发布页](https://github.com/Bdysj/deepseek-harness/releases) 下载 Windows x64 EXE 或 Apple Silicon DMG。已安装的桌面应用会自动检查分支的新版本。点击左下角的更新即可下载并显示进度；重启后新版本会替换旧版本，下载的安装包也会被删除。

上游 DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## 开发者预览

DeepSeek Harness 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

### 通过 `npm` 运行

安装 `Node.js`，然后运行：

```sh
npx @deepseek-ai/dsh web
```

该命令默认会在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

<a id="run-from-source"></a>

### 从源码运行

如需从仓库源码运行：

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 会准备仓库产物。`pnpm dsh web` 会直接使用这些已构建产物，不会重新构建。

## 社区与支持

- 通过 [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions) 提交反馈或 bug 报告。
- 为你的插件仓库添加 [`dsh-plugin`](https://github.com/topics/dsh-plugin) 话题，便于被发现。
- 欢迎加入 DeepSeek Harness 企微群！扫描下方二维码填写入群问卷，小助手会定期发送入群邀请。

<table>
  <thead>
    <tr>
      <th align="center">入群问卷</th>
      <th align="center">微信公众号</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center"><a href="https://trtgsjkv6r.feishu.cn/share/base/form/shrcnIt5twSVdLGD52KJBckGCgg"><img src="https://cdn.deepseek.com/harness/readme/community-wecom-survey.png" alt="DeepSeek Harness 入群问卷二维码" width="180" height="180"></a></td>
      <td align="center"><img src="https://cdn.deepseek.com/harness/readme/community-wechat-official-account.png" alt="DeepSeek Harness 团队微信公众号二维码" width="180" height="180"></td>
    </tr>
  </tbody>
</table>

## 参与贡献

参见 [CONTRIBUTING.md](CONTRIBUTING.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`pnpm run dev:web` 会在一个终端里完成构建、启动，并在源码修改时重建 client bundle；`make help` 列出 Web 与 Desktop 对应的 Make target。完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
