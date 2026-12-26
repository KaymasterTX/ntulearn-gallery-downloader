# NTULearn 课程媒体下载

**[下载最新版本](https://github.com/KaymasterTX/ntulearn-gallery-downloader/releases/latest)** · 在 Assets 里选择 `ntulearn-gallery-downloader-v1.0.1.zip`，解压后加载直接含 `manifest.json` 的文件夹。需自行登录课程平台，并已获准自动保存所选材料。

在课程的 Media Gallery 中选择讲次，把播放器已提供的下载入口整理成一条队列。支持分别选择视频、带时间轴的字幕和 TXT 逐字稿。面向桌面版 Chrome 或 Edge，使用 Manifest V3。

> 这是独立的学习工具，与 NTU、Blackboard 或 Kaltura 无隶属关系。只可用于学校、平台及课程权利人明确允许自动操作和保存的材料。能播放课程不代表获得批量下载或再分发许可。请勿上传课程内容、截图、学生资料或登录信息。参见 [NTU 图书馆版权说明](https://libfaq.ntu.edu.sg/faq/261675)。

## 快速开始

1. 使用 Chrome 106+ 或相应版本 Edge，在扩展管理页启用开发者模式，选择“加载已解压的扩展程序”，指向包含 `manifest.json` 的目录。
2. 自行登录课程平台，刷新 Media Gallery，在右下角点“批量下载”。如果当前网址未显示按钮，请点击工具栏的扩展图标。
3. 每次扫描后均默认不勾选讲次。先选一条允许下载的讲次。只需字幕时取消“视频”，勾选“字幕”。点“下载所选”，核对讲次和文件数量后确认。取消不会提交下载。
4. 处理期间保留原课程页和队列页。浏览器负责实际写入文件。按 Ctrl+J 核对结果，避免重复下载。

视频和字幕各取下载面板里首个符合条件的选项，多路视频时请核对文件内容，逐字稿跟随当前语言。未开放的选项会显示缺失。页面改版、登录过期或第三方嵌入限制都可能使扫描失败。不要尝试绕过这些限制。

## 权限与隐私

| 权限 | 用途 |
| --- | --- |
| scripting、webNavigation | 在 NTULearn 和 Kaltura 页面中识别课程列表和播放器框架 |
| downloads | 匹配当前队列触发的下载并显示进度。该权限使扩展有能力读取浏览器下载信息 |
| storage | 在浏览器会话中记录临时标签页和框架标识，便于清理 |

扫描使用已有的页面登录状态，无需把密码、Cookie 或课程链接填入代码。浏览器仍会保留下载历史及保存的文件。平台可能记录访问行为。维护者收到问题报告时只需要脱敏后的复现步骤。

## 维护与验证

`gallery.js` 读取列表，`player.js` 查找现有下载按钮，`runner.js` 编排任务，`queue.js` 呈现队列。`background.js` 与 `gallery-button.js` 负责入口和临时标签页。在源码根目录用 Node.js 24 运行 `node --test --test-isolation=none tests/queue.test.cjs`。测试使用模拟数据，不需要课程账号。

## 署名分享与商业授权

欢迎署名分享原版及非商业修改版。请注明 [KaymasterTX](https://github.com/KaymasterTX) 和[项目出处](https://github.com/KaymasterTX/ntulearn-gallery-downloader)，保留许可及版权声明，并说明所做修改。**商业使用须事先取得明确书面授权。**

详见[使用许可](LICENSE)。以上条件只适用于作者有权授权的部分。第三方组件及上游贡献保留各自许可。
