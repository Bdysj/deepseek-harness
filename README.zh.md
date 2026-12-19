# DeepShit Harness

[English](README.md) | 中文

**DeepShit Harness** 是 DeepSeek Harness 的非官方视觉分支。[分支预览版](https://github.com/Bdysj/deepseek-harness/releases) 不是 DeepSeek AI 发布或认可的版本。下文的 `@deepseek-ai` 命令使用上游软件包。

在分支的 [GitHub 版本发布页](https://github.com/Bdysj/deepseek-harness/releases) 下载 Windows x64 EXE 或 Apple Silicon DMG。已安装的桌面应用会自动检查分支的新版本。点击左下角的更新即可下载并显示进度；重启后新版本会替换旧版本，下载的安装包也会被删除。

上游 DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## DeepShit 核心特性

[![DeepShit Harness 20 秒宣传片](.github/assets/deepshit-promo.gif)](https://github.com/Bdysj/deepseek-harness/releases/download/deepshit-promo/deepshit-harness-promo-20s.mp4)

点击预览图观看带声音的 20 秒宣传片。

- **启动动画：** 5 秒卡通开场，分亮色和暗色两版，带音效。
- **空白会话鲸鱼：** 新会话中央悬浮一只鲸鱼，点击会播放动画。
- **思考队列：** 模型思考时不再转圈，鲸鱼在四格队列里循环拉屎。
- **侧栏徽标：** 左上角徽标显示纯数字版本号，点击播放彩蛋动画。
- **Token 等级：** 本轮 Token 计量分五阶进化；满级目标和单轮最大值在“特效设置”里配置。
- **上下文压力罐：** 上下文用量从 0% 到 100% 实时填充，超过 90% 时警告。
- **删除会话：** 右键会话、确认后删除；默认工作区的会话会一并清理临时文件。
- **删除特效：** 马桶冲刷、黑洞汲取、屏幕清洁三选一，全窗口播放，可开关音效；动画盖住窗口时才真正删除。
- **应用内更新：** Windows 和 macOS 都能在应用内下载并显示进度，重启一次即刷新版本。

## DeepShit 更新日志

发布版本号全为数字：`<上游版本>.<UTC 日期>.<构建序号>.<重试次数>`。

- **0.3.0-rc.3.20261219.8.1：** 更新并重启后，自动删除已安装版本及更旧版本的安装包。
- **0.3.0-rc.3.20261218.7.1：** 新增三种删除会话特效和“特效设置”页（特效、音效、预览、Token 等级）。
- **0.3.0-rc.3.20261218.6.1：** 新增应用内更新下载进度，重启后自动替换新版本。
- **0.3.0-rc.3.20261217.x：** 发布改用纯数字版本号，Windows x64 和 macOS arm64 安装包一起发布。
- **0.3.0-rc.1 预览版：** DeepShit 品牌、启动动画、思考队列、Token 等级、上下文压力罐和删除会话。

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
