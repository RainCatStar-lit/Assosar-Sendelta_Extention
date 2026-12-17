# Assosar 工作台（校宝增强）· 0.7.1 Beta

面向校宝学生端的小范围内测 Chrome / Edge 扩展。**非学校官方产品**。

当前为 **2.0 壳子阶段**：扩展会在校宝任务、日程、成绩、考勤、考试等页面全屏接管，提供模块导航、设置和皮肤；**作业模块可用**，日程/成绩/考勤/资料库/考试/测评暂为占位或跳转校宝，问卷直接跳转校宝页面。

## 界面预览

### 当前发布版（`main` · 0.7.1-beta.1）

![当前发布版：Assosar 工作台（合成示例数据）](docs/images/current-main-0.7.1.png)

> 这是现在 `main` 上的轻量发布版：全屏接管壳子 + 作业流程 + 设置/皮肤；其他模块暂为占位或跳转。下载即用，安装步骤见下方。

### 开发中预览（`preview/assosar-a` 分支）

![开发中预览：Assosar A 首页（合成示例数据）](docs/images/preview-assosar-a.png)

> 开发中预览来自贡献者 **AtheNoctua** 的 PR #4（<https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/pull/4>），包含课表、动态成绩、考勤、资料库、液态玻璃外观与学习助手等探索，目前仍有交互细节（如滚动、翻页过渡动画）待打磨，**不作为正式发布包**。想试用请切到 `preview/assosar-a` 分支查看/构建：<https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/preview/assosar-a>；相关提交保留原作者 AtheNoctua 的署名，后续更新以其 fork / PR 为准。

## 下载

- 安装包：[releases/assosar-0.7.1-beta.1.zip](releases/assosar-0.7.1-beta.1.zip)
- 校验文件：[releases/assosar-0.7.1-beta.1.zip.sha256](releases/assosar-0.7.1-beta.1.zip.sha256)
- SHA-256：`84bb196350726b5152f383c23fc76f1ccb5f06c79904903b27d07d75c04519c8`

解压后包内还有 `START-HERE.md`（内测说明）、`RELEASE.json` 与逐文件 `SHA256SUMS.txt`。

## 安装与更新

1. 将 ZIP 完整解压到一个固定目录；不要在 ZIP 内加载，安装后也不要移动目录。
2. Chrome 打开 `chrome://extensions`，Edge 打开 `edge://extensions`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压目录里的 `extension` 文件夹（其中直接包含 `manifest.json`）。
4. 用同一浏览器配置文件登录校宝学生端，例如任务页：`https://sendeltastudent.schoolis.cn/Home#!/task/list`。
5. 刷新后进入任务/日程/成绩/考勤/考试等页面，扩展会自动全屏接管；其他页面保留右侧快捷入口。
6. 更新时保留原安装目录与扩展 ID，把新文件覆盖进去，再在扩展管理页点「重新加载」并刷新已打开的助手页面。不要为了重试提交而换目录、清理数据或重装。

## 使用说明

- **模块导航**：顶部 01–08 编号导航切换模块；右上角「设置」可调整模块顺序、开关、空间皮肤和本地背景图。
- **退出接管**：点击右上角「退出接管」或按 Esc，回到校宝原页面。
- **作业模块**：找作业 → 写答案/添加附件 → 核对并交上。只有勾选确认后才会正式提交；附件上传成功不等于作业已交。首次提交关闭的作业会明确警告并二次确认，学校仍可能拒绝。
- **皮肤与背景**：五套内置皮肤（跟随系统/极夜/晨雾/松间/纸间）；背景图片只保存在本机浏览器 IndexedDB，不上传、不打包、可移除。
- **隐私**：不要求复制 Cookie、密码或令牌；使用浏览器既有校宝会话。草稿、文件队列和防重标记按账号保存在本机，未加密。本仓库不包含任何 HAR、抓包或个人数据。
- **限制**：内测非商店签名包；当前未在已安装扩展上完成真实学校端到端验收；课程表/成绩/考勤等新模块尚未接入数据；写入类操作（问卷填写、云盘修改、测评提交等）不纳入 2.0；不要用清数据绕过防重锁。

## 参与开发

- 源码、测试、接口地图与设计文档在 **`dev` 分支**：<https://github.com/RainCatStar-lit/Assosar-Sendelta_Extention/tree/dev>
- 已知校宝接口脱敏地图：`dev` 分支的 `docs/api-map.md` 与 `evidence/2.0/api-map.json`；模块清单见 `docs/2.0-school-modules.md`。
- 开发约束：新模块默认只读；不绕过账号核验、关闭标记检查、防重锁、单次提交与回读核对；任何提交前先跑测试。
- 禁止提交 HAR、Cookie、令牌、学生/教师个人信息、答案、成绩、附件地址；接口地图工具只输出结构。

## 版本

- **0.7.1-beta.1**：全屏接管壳子、模块导航、设置/排序、空间皮肤、本地背景图；作业可用，其余模块占位或跳转。
- 0.6.2-beta.1 的归并/上传反馈待办记录在 `dev` 分支 `docs/0.6.2-beta.1-backlog.md`，暂缓实现。

## 许可

见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。