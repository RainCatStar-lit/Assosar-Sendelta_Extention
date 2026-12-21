# Assosar A · 0.8.3-b3｜第一轮公开内测

适配 Sendelta 校宝学生端的非官方 Chrome / Edge 扩展。第一轮内测开放给愿意反馈的用户，不是稳定版，也未上架浏览器商店。建议从首页、课表、主题和设置开始试用；**正式作业的上传、提交与结果查询请使用校宝原站**。

**[GitHub Releases](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/releases)** · [安装与回退](#安装与回退) · [提交反馈](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/new)

发布后请在标记为 **Pre-release** 的 `v0.8.3-b3` 条目中选择 `assosar-0.8.3-b3.zip`，旁边的 `.zip.sha256` 可核对下载完整性。不要将 GitHub 自动生成的 `Source code` 压缩包当作内测安装包。

**本轮重点：** [flour1sh1ng](https://github.com/flour1sh1ng) 在 [PR #5](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/5) 和 [PR #8](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/8) 中优化了模块切换动效、浅色主题和壁纸下的显示，并改进课表、首页时钟与设置。b3 进一步加入字重调节，改善「打开校宝原页」的兼容性，并减少作业核对误报。项目保留系统「减少动态效果」支持；欢迎反馈切换掉帧、闪烁或浅色／深色对比度问题。

**贡献来源：** A 版由 **AtheNoctua** 在 [PR #4](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/4) 中开发，原版保存在 [`assosar-AtheNoctua-A`](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/assosar-AtheNoctua-A)。本轮内测采用 **flour1sh1ng** 在 A 版基础上的改进，沿用现有预览分支名 `assosar-flour1sh1ng-0.8.3-b2`；安装版本以扩展管理页显示的 `0.8.3-b3` 为准。

## 界面预览

![Assosar A 首页：下一节课卡片右侧显示当前时间，课程、作业和成绩均为合成示例](docs/updates/0.8.3-b2/home-clock.png)

| 课表 | 设置 |
| --- | --- |
| ![课表周视图](docs/updates/0.8.3-b2/timetable.png) | ![设置：圆角预览与时钟选项](docs/updates/0.8.3-b2/settings-radius-clock.png) |

![深色主题首页](docs/updates/0.8.3-b2/home-clock-dark.png)

[![0.8.3-b3：设置中的字号与字重滑杆](docs/updates/0.8.3-b3/settings-font-weight.png)](docs/updates/0.8.3-b3/settings-font-weight.png)

以上为 b2 / b3 的合成数据截图，不包含真实账号信息。运行 `node scripts/preview-refraction.mjs` 后，用 Edge 或 Chrome 打开 `evidence/edition/refraction.html`，可以拖动背景对比开启和关闭折射时的效果。

## 0.8.3-b3 更新

- 「设置 → 字体」新增「字重」滑杆（400–700，默认 500）；正文字重默认提升为 500，并移除会削弱笔画锐度的字体平滑设置，说明文字与列表文字跟随该设置。使用思源宋体、文楷等偏细字体时，可直接调到「较粗」或「加粗」。
- 作业核对忽略答案首尾空白与换行差异，减少学校内容一致却提示「未提交 / 不一致」的误报；附件仍按名称、类型与地址严格比对。内测期间应以校宝原站结果为准。
- 改善「打开校宝原页」等原生链接的兼容性。

## 0.8.3-b2 更新

- 首页「下一节课 / 正在上课」卡片右侧新增时钟，可在「设置 → 时间显示」开关，并选择「时:分」或「时:分:秒」。
- 课表周视图改为等高行布局，完整显示时间、课程、地点和教师；同一学科相邻连堂自动合并；新增「课程块间隙」滑杆（0–12px），调整即时生效并记住。
- 搜索弹窗支持点击外部空白关闭。
- 「设置 → 背景」新增内置壁纸「余霞成绮」；「设置 → 字体」新增字体预设、自定义字体和 12–20px 字号滑杆；设置页按主题分组，支持逐组展开/收起并记住状态。

## 0.8.3-b1 更新

- 课表周视图改用按实际时间比例的时间轴，相邻的同一课程合并展示，首尾无课的日期列自动收起，当前时间线按真实时间定位。
- 「设置 → 外观」新增圆角调节（0–40px）；拖动时在滑杆下方显示预览方框，停止操作 3 秒后自动收起。预览使用 2px 反色边框，适配浅色、深色和壁纸背景。

## 安装与回退

1. 把内测 ZIP 完整解压到固定目录，建议使用独立浏览器配置。保留旧版目录和数据；如果在同一配置中安装，先在扩展管理页停用旧 Assosar 和同类脚本，避免两套界面重叠，不必卸载。
2. 在 Edge 打开 `edge://extensions`，或在 Chrome 打开 `chrome://extensions`。开启开发者模式，点「加载已解压的扩展程序」，选择解压目录内的 **extension** 文件夹。里面应直接能看到 manifest.json。
3. 用同一个浏览器配置文件正常登录 [校宝学生端](https://sendeltastudent.schoolis.cn/Home#!/task/list)，刷新任务页。也可以点扩展图标独立打开。每次只打开一个工作台。如果提示其他标签占用，关闭另一个工作台所在的标签，再点「重新连接」。
4. 侧栏「退出接管」或 Esc 可返回原站。「打开校宝原页」会在单独标签打开当前模块的原版。停用 A、重新启用旧版、刷新页面即可切回。

**不同安装目录可能使用不同的扩展 ID。** 旧版的本地草稿、上传队列和提交防重记录不会自动迁移。如果旧版仍有待核实的提交，请先在原版校宝核对，不要跨版本重复提交。需要回退时，可按上面的步骤切回原安装，也可从 [main 的版本说明](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/blob/main/README.md) 获取 `0.7.1-beta.1` 安装包。

## 先试这几项

- 今天显示当前或本周下一节课、今日安排、待交作业、按截止日统计的周作业量和最新成绩。「下一节课」卡片右侧可按设置显示当前时间（时:分或时:分:秒）。在「设置」里用开关和上下箭头自定义首页和侧栏。背景图保存在本机。选用壁纸后，桌面侧栏和内容外层自动全透明。在「设置 → 外观」分别调整背景遮罩和卡片不透明度。卡片调至 0% 即可去掉卡片底色与模糊，背景遮罩调至 0% 可看到壁纸原色。还可以拖动「圆角」滑杆（0–40px），拖动时下方显示预览方框，停止操作 3 秒后自动收起。布局 JSON 仅带外观和排列。
- 「设置 → 字体」可切换字体预设或输入本机字体名，调整 12–20px 字号与 400–700 字重；设置页按主题分组，可逐组展开或收起。
- 搜索框、按钮、滑杆和提醒开关会透出底下的颜色。搜索框和按钮会沿弧形边缘轻微折射背景，文字与图标保持清晰。纹理丰富的壁纸更容易看出折射。开启减少透明度或高对比度会停用折射。指针移动时高光跟随，开启系统的减少动态效果后保持静止。壁纸亮度在本机估算，用于调整文字对比度。
- 按 Ctrl+K 或 ⌘K 搜索作业、功能和已加载的课程、资料。用方向键选中后按 Enter，点击弹窗外空白处可关闭。右上角眼睛可以隐藏成绩和教师反馈。
- 作业默认按日期分组。置顶和「本地完成」只供自己整理。上传按文件计数。附件准备好后仍要核对、勾选确认并提交。只有学校状态、答案及附件回读符合预期才显示完整核验成功。遇到结果不明只查询，避免反复发送或清理防重记录。
- 课表按东八区显示，支持列表、周视图、课程详情和按周导出 ICS。周视图按等高行展示完整课程信息，合并相邻的同一学科课程，并自动收起首尾无课的日期列；课程块间隙可在课表顶部调整（0–12px）。导出文件可能包含课程名称、时间、地点和待交作业，请妥善保管。导入日历后不会自动同步。
- 成绩历史由本机从首次查看成绩页起记录，每科保留最近 40 次变化。点击科目展开可试算下次考试要拿多少分。GPA 使用可查看的 4.0 分段规则，目标、权重与预测只供规划，请以学校成绩单为准。
- 考勤按学校返回的课次汇总与迟到、早退规则计算。可调整提醒线并查阅每天的上课记录。遇到未确认的数字状态或调课代码，请在原站核对。
- 资料库按需读取作业附件、老师分享及个人云盘。支持筛选、收藏、最近打开、选择下载和图片／PDF 预览。预览受浏览器、跨域与链接有效期限制。批量下载按科目归档，实际完成情况看浏览器下载记录。云盘样本缺少非空列表，遇到无法识别的结构请使用「校宝资料库」。
- 考试、测评和问卷使用原站。课表、成绩、考勤和云盘为只读。校宝接口如有调整或权限差异，请用原页确认。

## 已知限制与反馈

- 模块切换已有过渡，页面滚动与列表翻页并不都带动画。开启系统「减少动态效果」时，界面会停用过渡动画；这属于预期行为。
- 欢迎在 [Issues](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues) 反馈卡顿、闪烁、窄屏错位、文字看不清或课表差异。请带上 `0.8.3-b3`、浏览器版本、主题、系统动效设置和复现步骤。截图或录屏请使用合成数据或遮盖个人信息。

## 提醒与隐私

「设置 → 学习提醒」中可选新作业、批改、多档截止提醒、课表与成绩变化、每日摘要、免打扰与待交角标。系统通知需手动开启并授权，默认关闭。浏览器运行时约每 30 分钟检查，时间按东八区计算，首次建立基线。睡眠、断网、退出登录或浏览器关闭可能导致漏报。

学习助手的专注计划、关键词提取和任务拆分在本机运行。可选的 DeepSeek 需要你自己的 API 密钥，可能计费。只有填写密钥、检查文字、逐次勾选并点击发送后，才会用该密钥直接调用 [DeepSeek API](https://api-docs.deepseek.com/)。请求内容包括编辑框文字和固定任务指令。先删掉姓名、学号、学校内部材料等隐私内容。密钥不会写入扩展存储，离开助手即清空。没有自动发送答案、成绩或附件的功能。

校宝登录使用已有浏览器会话。缓存、草稿、待上传文件、提交标记、成绩历史和本地偏好不加密。请使用自己的浏览器配置文件。附件可能由学校指定的外部文件服务提供。请勿把 Cookie、令牌、成绩、答案、HAR 或带签名的附件链接发到公开渠道。

## 验证范围

本轮候选的自动化测试结果为 **427 项通过、0 项失败**，扩展 ZIP 可构建。[PR #5](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/5) 和 [PR #8](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/8) 另记录了贡献者报告的合成数据浏览器检查，包括桌面与窄屏课表、外观设置和字重预览。**尚无真实校宝账号的端到端验收结论**，不把 Chrome／Edge 的安装说明视为所有设备或学校环境均已验证。附件限制、作业核对与异常处理见 [扩展使用说明](extension/README.md)。

## 协作开发入口

- **欢迎一起把工作台做得更完整。** 欢迎提交界面改进、文档、测试和只读模块；新贡献请以 [`dev` 分支](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/dev) 为基础并将 PR 目标设为 `dev`（`main` 用于发布）。新手可以从 GitHub 的小范围任务开始，提交前请阅读[贡献指南](./CONTRIBUTING.md)。
- 适合先讨论或认领的方向：修复[未完成界面的无限嵌套](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/issues/2)、完善移动端和键盘体验、为日程/成绩/考勤等模块实现只读展示。欢迎先开 Issue 说明方案，避免重复劳动。
- 校宝已知接口脱敏地图：[docs/api-map.md](./docs/api-map.md)（机器可读：[evidence/2.0/api-map.json](./evidence/2.0/api-map.json)）
- 模块/路由/字段清单：[docs/2.0-school-modules.md](./docs/2.0-school-modules.md)
- 2.0 自定义功能与皮肤构思：[docs/2.0-customization.md](./docs/2.0-customization.md)
- 0.6.2 待办记录：[docs/0.6.2-beta.1-backlog.md](./docs/0.6.2-beta.1-backlog.md)
- 接口地图工具：[scripts/api-map.mjs](./scripts/api-map.mjs)：只读 HAR，只输出路径、方法、参数名与字段类型；**禁止提交 HAR、Cookie、令牌、答案、成绩、附件地址等原始数据**。当前仓库不包含任何 HAR。
- 开发约束：新模块默认只读；不绕过账号核验、关闭标记检查、防重锁、单次提交与回读核对；写操作需单独评审。

## 开发与验证

该分支从 [Assosar dev](https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/6d14143d29547db393381e6947e2fa01632c33260b83d5728e8bfc141b51ed21) 派生。依赖原版 MV3 接口，运行时无需安装 npm 包。保留在 docs 和 evidence/ui-beta 中的其他上游资料对应旧版本，不能用作 A 版测试结论。

用 Node 24 或以上在项目根目录执行下列命令。

```powershell
node --test --test-isolation=none tests/*.test.mjs
node scripts/build-beta.mjs
```

浏览器测试另需 Playwright。将 PLAYWRIGHT_ROOT 设为 playwright 包的绝对路径，CHROMIUM_PATH 指向兼容的 Edge 或 Chromium 可执行文件。按下面的命令分别验证，所有学校请求都应被测试夹具拦截。最后一个脚本会将未打包的扩展加载到临时配置内。

```powershell
node tests/glass-browser.mjs
node tests/control-glass-browser.mjs
node tests/refraction-browser.mjs
node scripts/preview-refraction.mjs
node tests/native-smoke.mjs
node tests/takeover-browser-smoke.mjs
node tests/workspace-browser-smoke.mjs
node tests/academic-browser.mjs
node tests/assistant-browser.mjs
node tests/edition-browser.mjs
```

构建脚本仅打包白名单中的运行文件和公开说明。附件、示例数据和测试截图不进入安装包。
