<img align="right" width="64" height="64" alt="Assosar 项目图标" src="https://raw.githubusercontent.com/RainCatStar-lit/Assosar-Sendelta_Extention/assosar-AtheNoctua-A/extension/icon-128.png" />

# Assosar · 校宝增强工作台

[![0.8.3-b3 第一轮公开内测](https://img.shields.io/badge/0.8.3--b3-Pre--release-4F46E5?style=flat-square&logo=github)](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/releases) [![支持 Chrome 和 Edge，Manifest V3](https://img.shields.io/badge/Chrome%20%2F%20Edge-MV3-2563EB?style=flat-square&logo=googlechrome&logoColor=white)](#安装与回退) [![MIT 许可证](https://img.shields.io/badge/License-MIT-15803D?style=flat-square)](LICENSE)

Assosar 是校宝学生端的非官方 Chrome / Edge 扩展，可集中查看课表、作业和成绩。目前处于内测阶段，未上架浏览器商店。[查看贡献者](#贡献者)

## 第一轮公开内测：0.8.3-b3

**[前往 GitHub Releases](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/releases)** · [安装与回退](#安装与回退) · [提交内测反馈](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new)

发布后，在 `v0.8.3-b3`（**Pre-release**）的 Assets 中下载 `assosar-0.8.3-b3.zip`，可用同名 `.zip.sha256` 核对完整性。不要下载 GitHub 自动生成的 `Source code` 压缩包来安装。

这一轮采用 **flour1sh1ng** 在 **AtheNoctua 的 Assosar A** 基础上打磨的版本，重点想听听大家对视觉和动效的反馈：

- **切换手感：** 首页、课表和作业等模块切换时，试试看方向过渡是否清楚、是否卡顿。
- **日常可读性：** 看看浅色主题和窄屏课表是否好读，试试首页时钟，以及字体、字号和字重设置。
- **返回原页：** 试试能否正常回到校宝原页。b3 也减少了因空白和换行差异造成的作业核对误报。详见 [b3 版本说明](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/assosar-flour1sh1ng-0.8.3-b2#readme)。

> **试用建议：** 优先用独立浏览器配置体验。b3 已通过自动化测试，但尚未完成真实校宝账号的端到端验收。**正式作业请在校宝原站上传、提交并核对结果。**

### 其他版本

- **从 0.7.1 升级：** 建议优先试用 `0.8.3-b3` 体验新版界面，保留旧版用于回退：[0.7.1-beta.1 安装包](releases/assosar-0.7.1-beta.1.zip) · [校验文件](releases/assosar-0.7.1-beta.1.zip.sha256)。
- **体验原版 Assosar A：** [`0.8.3-a.1` 预览分支](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/assosar-AtheNoctua-A) · [下载分支源码 ZIP](https://codeload.github.com/RainCatStar-lit/Assosar-Sendelta_Extention/zip/refs/heads/assosar-AtheNoctua-A)。可解压加载，不是 GitHub Release 安装包。

## 界面预览

[![0.8.3-b3 字体设置：字号与字重（合成示例数据）](https://raw.githubusercontent.com/RainCatStar-lit/Assosar-Sendelta_Extention/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b3/settings-font-weight.png)](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b3/settings-font-weight.png)

[首页时钟](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b2/home-clock.png) · [课表周视图](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/assosar-flour1sh1ng-0.8.3-b2/docs/updates/0.8.3-b2/timetable.png) · [Assosar A 原版界面](docs/images/preview-assosar-a.png) · [0.7.1 界面](docs/images/current-main-0.7.1.png)

## 安装与回退

1. 将 ZIP 完整解压到固定目录，例如 `D:\Assosar\0.8.3-b3`。**保留旧版目录和数据。** 若在同一个浏览器配置中试用，先停用旧 Assosar 和同类脚本，不用卸载。
2. 打开 `chrome://extensions` 或 `edge://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」，选择解压后的 `extension` 子目录。该目录下应直接有 `manifest.json`。
3. 用同一个浏览器配置登录[校宝学生端](https://sendeltastudent.schoolis.cn/Home#!/task/list)，刷新任务页；也可点击浏览器工具栏的 Assosar 图标打开工作台。

**回退：** 停用 b3，重新启用旧版，再刷新校宝。不同安装目录可能对应不同的扩展 ID，旧版草稿、上传队列和提交防重记录不会自动迁移。拿不准作业是否已提交时，先去校宝原站核对，不要跨版本重复提交。

## 内测反馈

欢迎反馈切换卡顿、主题对比度、窄屏错位或课表与原站不一致。请先[查看已有 Issues](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues)，再[新建 Issue](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new)或补充已有问题。

请附上扩展与浏览器版本、复现步骤和实际表现。若与主题或系统「减少动态效果」设置有关，也请注明。截图和录屏请先脱敏，不要发账号凭据、成绩或私人附件链接。

## 贡献者

- [AtheNoctua](https://github.com/AtheNoctua)
- [flour1sh1ng](https://github.com/flour1sh1ng)

[贡献者页：版本来源、贡献记录与参与方式](docs/CONTRIBUTORS.md)

## 许可与来源

见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。请遵守学校与服务方的使用条款，只操作本人有权访问的账号和数据。
