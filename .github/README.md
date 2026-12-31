<div align="center">

# DeepShit Harness

**Shit everything you want**

中文 | [English](README.en.md)

[![最新版本](https://img.shields.io/github/v/release/Bdysj/deepseek-harness?filter=desktop-v*&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&color=4D6BFE)](https://github.com/Bdysj/deepseek-harness/releases)
![平台](https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Windows%20x64%20%7C%20macOS%20Apple%20Silicon-333)

</div>

> 第一眼：正经大厂出品的 AI 智能体工作台。
> 第二眼：一头蓝鲸正在你的屏幕上憋大招。

**DeepShit Harness** 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的非官方整活分支：内核原封不动，还是那套“一切皆插件”的正经智能体框架；皮囊被我们彻底玩坏了。本分支的安装包由社区自行发布，**不是 DeepSeek AI 官方出品，也没有获得官方认可**。

## 0.3.54 新功能

- 编辑历史消息会创建新分支，原对话仍可查看。保留当前文件，或预览后恢复有记录的修改。检测到其他编辑会保护文件。支持撤销上次恢复，无需 GitHub。
- 电脑操作用橙色箭头显示智能体位置。后台操作保留你的指针，前台操作可能使用系统鼠标。新增页面控件定位和动作结果检查。
- 悬停左侧刻度预览问题，点击跳转。Windows 桌面版的刻度随播放音量变化，悬停时静止。

## 🎬 32 秒看懂它有多离谱

https://github.com/user-attachments/assets/9c5bdf21-984f-4e98-9bc1-953c497e0348

## 💩 核心特性

- **开场即社死：** 5 秒卡通启动动画。蓝鲸先装正经大厂，下一秒画风突变、当场拉一坨，`Deepseek` 被轰成 `DeepShit`。亮色暗色各一版，自带音效。
- **空白会话不寂寞：** 新会话正中间漂着一头鲸鱼，手欠戳一下，它就给你现场表演。
- **思考不转圈，鲸鱼排队拉：** 模型思考时没有无聊的转圈圈，只有四格循环队列，第五坨进场，第一坨丝滑出队。
- **左上角彩蛋徽标：** 显示纯数字版本号，点一下就解压一发。
- **Token 越肝越离谱：** 本轮 Token 计量五阶进化，从嫩芽小坨一路升到亿级宇宙屎神。满级目标和单轮上限在“特效设置”里自己定。
- **上下文压力罐：** 上下文用量从 0% 实时灌到 100%，超过 90% 爆仓震动报警，提醒你该压缩或者开新会话了。
- **删会话也要仪式感：** 右键删除会话，三种全屏特效任选。
  - 🚽 **马桶冲刷：** 会话掉进马桶，一键冲走。
  - 🕳️ **黑洞汲取：** 黑洞把会话吸进去，最后炸成星光。
  - 🧽 **屏幕清洁：** 泥巴糊满窗口，高压水枪冲个干净。
  - 音效可开可关；动画盖满整个窗口那一刻，会话才真正删掉。默认工作区的会话会顺手把临时文件一起带走。
- **更新不用再下安装包：** 左下角提示有新版，点一下就在后台下载、显示进度，重启一次版本号自动刷新。装完的安装包自动清理，不在你电脑里占坑。

## 📦 下载安装

到 [Releases 页面](https://github.com/Bdysj/deepseek-harness/releases) 下载最新的 `desktop-v*` 版本：

| 系统 | 文件 |
| --- | --- |
| Windows x64 | `Deepshit-Harness-win-x64.exe` |
| macOS Apple Silicon | `Deepshit-Harness-mac-arm64.dmg` |

安装包没有签名。macOS 第一次打不开时，在“应用程序”里右键应用，选“打开”；Windows 弹出 SmartScreen 时，点“更多信息”再点“仍要运行”。

装好之后就不用再来这里了，以后的新版本直接在应用里点更新。

## 📝 更新日志

版本号全是数字，不带提交编号。

- **0.3.4：** 获取可用模型时，自动填入接口公布的推理等级；内置目录没有的 Claude 模型，超高和最高等级现在会按所选等级发送。
- **0.3.3：** 优化本轮用量各档位文案，去掉“跳闸/停电”等易误解表述，改用更直观的用量解读与高用量开新上下文省 Token 提示。
- **0.3.2：** 第三方 baseURL 的模型推理强度现在会正常生效。
- **0.3.1：** 优化了已知问题。
- **0.3.0-rc.3.20261219.8.1：** 更新重启后，自动删除已经装过的安装包。
- **0.3.0-rc.3.20261218.7.1：** 新增三种删除会话特效和“特效设置”页（特效、音效、预览、Token 等级）。
- **0.3.0-rc.3.20261218.6.1：** 应用内更新显示下载进度，重启后自动换成新版。
- **0.3.0-rc.3.20261217.x：** 发布改用纯数字版本号，Windows 和 Mac 安装包一起发。
- **0.3.0-rc.1 预览版：** DeepShit 品牌、启动动画、思考队列、Token 等级、上下文压力罐和删除会话。

## 🐳 正经的部分

DeepShit Harness 的内核就是上游 DeepSeek Harness（`dsh`）：一个由 [DeepSeek AI](https://deepseek.com) 开发的开源智能体框架，基于“一切皆插件”的架构，由 [Cordis](https://github.com/cordiverse/cordis) 驱动。

- 上游文档：[deepseek-harness.github.io](https://deepseek-harness.github.io/deepseek-harness/)
- 从源码运行和开发：见仓库根目录的 [README](https://github.com/Bdysj/deepseek-harness/blob/master/README.zh.md) 和[开发指南](https://github.com/Bdysj/deepseek-harness/blob/master/docs/development.md)
- 运行前请先看[安全须知](https://github.com/Bdysj/deepseek-harness/blob/master/SAFETY.zh.md)

## 许可证

[MIT](https://github.com/Bdysj/deepseek-harness/blob/master/LICENSE)。第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](https://github.com/Bdysj/deepseek-harness/blob/master/THIRD_PARTY_NOTICES.md)。
