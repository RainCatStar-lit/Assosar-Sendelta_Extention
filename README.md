<img align="right" width="64" height="64" alt="Assosar A 项目图标" src="https://raw.githubusercontent.com/RainCatStar-lit/Assosar-Sendelta_Extention/preview/assosar-a/extension/icon-128.png" />

# Assosar · 校宝学习工作台

[![Assosar A 预览版](https://img.shields.io/badge/Assosar%20A-Preview-4F46E5?style=flat-square&logo=github)](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/preview/assosar-a) [![支持 Chrome 和 Edge，Manifest V3](https://img.shields.io/badge/Chrome%20%2F%20Edge-MV3-2563EB?style=flat-square&logo=googlechrome&logoColor=white)](#安装-assosar-a) [![MIT 许可证](https://img.shields.io/badge/License-MIT-15803D?style=flat-square)](LICENSE)

Assosar 是面向校宝学生端的 Chrome / Edge 扩展，把课表、待交作业、成绩和常用入口放进一个工作台。项目仍在小范围内测，**不是学校官方产品，也不是浏览器商店发布版**。

**[下载 Assosar A 预览版（ZIP，试用首选）](https://codeload.github.com/RainCatStar-lit/Assosar-Sendelta_Extention/zip/refs/heads/preview/assosar-a)** · [查看 A 版使用说明](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/preview/assosar-a#readme) · [提交反馈](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new) · [加入开发](#加入开发)

## 选哪个版本？

- **第一次体验：选 Assosar A。** 它是目前推荐试用的预览版，包含学习首页、课表周视图、待交作业、成绩、考勤和资料库。课表、成绩、考勤和云盘以只读方式展示；校宝原页仍可访问。下载链接指向 `preview/assosar-a` 的源码 ZIP，可直接加载其中的扩展，无需构建；它不是 GitHub Release 安装包。
- **正在使用 0.7.1：可以继续用，不用马上换。** 保留 [0.7.1-beta.1 安装包](releases/assosar-0.7.1-beta.1.zip)和[校验文件](releases/assosar-0.7.1-beta.1.zip.sha256)。这版以作业工作台为主，其他学业模块多为占位或跳转。包内有 `START-HERE.md`。

Assosar A 由 **AtheNoctua** 在 [PR #4](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/4) 中开发，维护者将快照同步到预览分支供试用。

## 界面预览

[![Assosar A 学习首页：课表、待交作业和成绩均为合成示例](docs/images/preview-assosar-a.png)](docs/images/preview-assosar-a.png)

截图使用合成数据，点击图片可查看原图。[查看 A 版完整预览说明](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/preview/assosar-a#界面预览) · [对照查看 0.7.1 界面](docs/images/current-main-0.7.1.png)。

## 安装 Assosar A

1. 将 ZIP 完整解压到固定目录。已安装旧版时，**保留旧版目录和数据**；试用时优先用独立浏览器配置。如在同一配置中试用，先停用旧 Assosar 和同类脚本，不必卸载。
2. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。启用「开发者模式」，点击「加载已解压的扩展程序」，选择解压后的 `extension` 子目录，里面应直接有 `manifest.json`。
3. 在同一个浏览器配置中登录[校宝学生端](https://sendeltastudent.schoolis.cn/Home#!/task/list)，刷新任务页，也可以点击工具栏扩展图标。点击「退出接管」或按 Esc 可返回原站。

**不同安装目录可能使用不同的扩展 ID。** 分开安装时，旧版的本地草稿、上传队列和提交防重记录不会自动迁移。想切回旧版，停用 A、重新启用旧版并刷新校宝即可。试用时先看首页、课表和作业列表；若有待核实的提交，请先去校宝原站核对，不要跨版本重复提交。附件上传成功不等于作业已提交。

## 欢迎反馈：说说哪一步卡住了

**不写代码也能帮到项目。** 找不到入口、窄屏显示不全、课表与原站不一致，或只是觉得某一步绕，都是有用的反馈。可以先[看看已有 Issues](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues)，有同类问题就补充你的情况；没有就[新建 Issue](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new)。

请尽量注明：**扩展版本、Chrome / Edge 版本、在哪个页面、怎么复现、预期结果与实际结果**。建议用合成示例；截图先遮盖姓名、学号等信息。不要公开发送密码、Cookie、令牌、原始 HAR、答案、成绩或私有附件链接。

## 加入开发

欢迎从 **UI 与无障碍、文档、测试、只读数据展示**入手，不用先熟悉整个项目。看到想做的任务，可以在 Issue 下留言认领；有新想法，也欢迎先开 Issue 说明使用场景和改进目标。

1. 阅读 [贡献指南](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/dev/CONTRIBUTING.md)，从 [`dev` 分支](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/dev) 建功能分支，PR 默认投向 `dev`。`main` 用于发布，`preview/assosar-a` 用于体验 A 版。
2. 一个 PR 尽量解决一个问题。说明用户能感知的变化、测试范围和结果；涉及界面时，欢迎附使用合成数据的截图。
3. 新模块默认只读；改动学校写入、权限或数据外发前先开 Issue 讨论。开发资料可从[脱敏接口地图](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/dev/docs/api-map.md)和[模块清单](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/dev/docs/2.0-school-modules.md)开始看。

## 许可与来源

见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。请遵守学校与服务方的使用条款，只操作本人有权访问的账号和数据。
