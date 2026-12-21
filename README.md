<img align="right" width="64" height="64" alt="Assosar 项目图标" src="https://raw.githubusercontent.com/RainCatStar-lit/Assosar-Sendelta_Extention/assosar-AtheNoctua-A/extension/icon-128.png" />

# Assosar · 校宝学习工作台

[![0.8.3-b3 第一轮公开内测](https://img.shields.io/badge/0.8.3--b3-Pre--release-4F46E5?style=flat-square&logo=github)](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/releases) [![支持 Chrome 和 Edge，Manifest V3](https://img.shields.io/badge/Chrome%20%2F%20Edge-MV3-2563EB?style=flat-square&logo=googlechrome&logoColor=white)](#安装与回退) [![MIT 许可证](https://img.shields.io/badge/License-MIT-15803D?style=flat-square)](LICENSE)

Assosar 是校宝学生端的非官方 Chrome / Edge 扩展，可集中查看课表、作业和成绩。项目仍在内测，未上架浏览器商店。[查看贡献者](#贡献者)

## 第一轮公开内测：0.8.3-b3

**[前往 GitHub Releases](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/releases)** · [查看 b3 说明](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/assosar-flour1sh1ng-0.8.3-b2#readme) · [提交反馈](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new)

发布后，请在 `v0.8.3-b3`（**Pre-release**）的 Assets 中下载 `assosar-0.8.3-b3.zip`，并用同名 `.zip.sha256` 文件核对完整性。GitHub 自动生成的 `Source code` 压缩包不是内测安装包。

这一轮采用 **flour1sh1ng** 在 **AtheNoctua A** 基础上打磨的版本。相比原版 A，模块切换加入方向过渡，浅色主题和窄屏布局有所改进，首页增加时钟，设置支持字体、字号和字重调节。b3 还改善了返回校宝原页的兼容性，并减少因空白和换行差异造成的作业核对误报。详见 [PR #5](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/5) 与 [PR #8](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/8)。

> **适合试什么：** 建议用独立浏览器配置，先试首页、课表、模块切换和外观设置。b3 的自动化测试通过；贡献者另报告了合成数据浏览器检查。这不等于真实校宝环境验收，**正式作业请在校宝原站上传、提交和核对结果**。

### 其他版本

- **想体验原版 A：** [`assosar-AtheNoctua-A`](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/assosar-AtheNoctua-A) 保留 [PR #4](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/4) 的 `0.8.3-a.1` 预览。[下载分支源码 ZIP](https://codeload.github.com/RainCatStar-lit/Assosar-Sendelta_Extention/zip/refs/heads/assosar-AtheNoctua-A)，可解压加载，不是 GitHub Release 资产。
- **正在使用 0.7.1：** 不必升级。保留 [0.7.1-beta.1 安装包](releases/assosar-0.7.1-beta.1.zip)、[校验文件](releases/assosar-0.7.1-beta.1.zip.sha256)和[旧版界面对照](docs/images/current-main-0.7.1.png)。包内有 `START-HERE.md`。

## 界面预览

[![0.8.3-b3 字体设置：字号与字重（合成示例数据）](https://raw.githubusercontent.com/RainCatStar-lit/Assosar-Sendelta_Extention/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b3/settings-font-weight.png)](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b3/settings-font-weight.png)

[首页时钟](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b2/home-clock.png) · [课表周视图](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b2/timetable.png) · [AtheNoctua A 原版界面](docs/images/preview-assosar-a.png)

## 安装与回退

1. 把下载的 ZIP 完整解压到固定目录。**保留旧版目录和数据**。如果在同一个浏览器配置中试用，先停用旧 Assosar 和同类脚本，不必卸载。
2. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。启用「开发者模式」，点击「加载已解压的扩展程序」，选择解压后的 `extension` 子目录，里面应直接有 `manifest.json`。
3. 在同一个浏览器配置中登录[校宝学生端](https://sendeltastudent.schoolis.cn/Home#!/task/list)，刷新任务页，或点击工具栏扩展图标。点击「退出接管」或按 Esc 可返回原站。

**安装到不同目录时，旧版的本地草稿、上传队列和提交防重记录不会自动迁移。** 要回退，停用 b3、重新启用旧版，再刷新校宝。若有待核实的作业，请先在原站确认，不要跨版本重复提交；附件上传成功不等于作业已提交。

## 反馈与贡献

欢迎反馈**切换动画卡顿、浅色／深色主题对比度、窄屏错位、课表与原站不一致**等问题。先[查看现有 Issues](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues)，没有同类问题就[新建 Issue](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new)。

请注明**扩展版本、浏览器版本、主题或系统「减少动态效果」设置、复现步骤与实际表现**。欢迎使用合成数据的截图或录屏；请先遮盖个人信息，不要公开发送密码、Cookie、令牌、原始 HAR、答案、成绩或私人附件链接。

欢迎参与 UI 与无障碍、文档、测试和只读模块。请先阅读[贡献指南](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/dev/CONTRIBUTING.md)，一般开发 PR 投向 [`dev`](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/dev)。涉及学校写入、权限或数据外发的更改请先开 Issue 讨论。开发可参考[脱敏接口地图](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/dev/docs/api-map.md)和[模块清单](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/dev/docs/2.0-school-modules.md)。

## 贡献者

- [AtheNoctua](https://github.com/AtheNoctua)：开发了 Assosar A 学习工作台，包括学习首页、课表周视图、成绩、考勤与资料库（[PR #4](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/4) · [A 版分支](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/assosar-AtheNoctua-A)）。
- [flour1sh1ng](https://github.com/flour1sh1ng)：在 A 版基础上改进模块切换动效、主题与布局，以及首页时钟和字体设置；这些改进用于首轮公开内测候选 `0.8.3-b3`（[PR #5](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/5) · [PR #8](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/8)）。

## 许可与来源

见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。请遵守学校与服务方的使用条款，只操作本人有权访问的账号和数据。
