# 已读开发与打包指南

## 第一次运行

使用 Node.js 24 和 npm。在仓库根目录运行以下命令。Windows PowerShell 如果限制运行 npm.ps1，可把 `npm` 写成 `npm.cmd`。

```sh
npm ci
npm run dev
```

打开 [localhost:5173](http://localhost:5173/)，点击顶部画布名称，选择「《乡土中国》示例画布」。也可以拖入自己的 TXT 文档，双击文档，选中文字并高亮。画布会出现引文卡，点击卡片上的书本图标能回到原文。

独立版、DSH 插件和开发服务器默认使用同一端口。同一浏览器配置下，同一站点也会共享本机画布库与模型设置。测试其他分支或第三方修改时，建议使用独立浏览器配置和测试文档，避免触及日常笔记和密钥。

要运行生产构建，先停止开发服务，再执行以下命令。

```sh
npm run build
npm start
```

`dist/` 包含前端资源。网页导入还依赖本地 Node 服务提供的 `/__canvas/read-web` 接口，直接打开 HTML 文件无法提供这一接口。

## 从哪里开始改

| 目标 | 相关代码 |
| --- | --- |
| 修改示例画布和纸页外观 | [示例数据](../src/storage/example.ts)、[纸页样式](../src/styles/paper.css) |
| 改变卡片、缩放和连线 | [画布交互](../src/canvas/)、[卡片](../src/blocks/)、[连线](../src/edges/)、[画布状态](../src/store/canvasStore.ts) |
| 让连线跟随文字 | [编辑器标记](../src/editor/extensions/AnchorMark.ts) 保存锚点 ID，[锚点注册表](../src/anchors/AnchorRegistry.ts) 提供位置，[端点解析](../src/edges/resolveTarget.ts) 供连线绘制使用 |
| 修改阅读标注和引文卡 | [阅读器](../src/reader/)、[生成引文](../src/reader/annotate.ts)、[定位原文](../src/reader/textAnchor.ts)、[引文卡](../src/blocks/QuoteBlock.tsx) |
| 调整 AI 提问与上下文 | [选文和连线](../src/ai/branch.ts)、[关联材料](../src/ai/association.ts)、[视觉上下文](../src/ai/visualContext.ts)、[模型请求](../src/ai/aiClient.ts) |
| 做知识库或导入导出工具 | [知识库](../src/knowledge/)、[数据迁移](../src/storage/schema.ts)、[文件包实现](../src/storage/package.ts)、[格式说明](../画布文件包说明.md) |
| 修改桌面启动或插件命令 | [Windows 入口](../tools/windows-entry.mjs)、[DSH 入口](../tools/dsh-entry.mjs)、[共用服务](../tools/release-server.mjs) |

## 浏览器测试

测试驱动默认使用 Windows 上标准路径安装的 Google Chrome。先启动 `npm run dev`，再开一个终端运行需要的测试。每个例子使用独立的浏览器会话。并行运行时给每个终端指定不同的 `CANVAS_TEST_PORT`。

```powershell
$env:CANVAS_TEST_PORT = '9531'
node --experimental-websocket tests/yidu.mjs
node --experimental-websocket tests/documents.mjs
node --experimental-websocket tests/ask-excerpt.mjs
node --experimental-websocket tests/package.mjs
```

这四个测试分别验证示例画布、文档阅读、选文提问和画布包往返。选文提问测试使用模拟响应，无需提供 API 密钥。截图保存在 `tests/shots/`。

## 构建 Windows 和 DSH 发行包

在支持运行 32 位程序的 64 位 Windows 上安装 Windows SDK。将下面两个官方 Node.js ZIP 原样放在根目录下的 `releases/` 中。打包脚本会核对文件的 SHA-256。

- [node-v24.24.0-win-x64.zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip)
- [node-v22.24.0-win-x86.zip](https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x86.zip)

如果 SDK 安装路径与 [打包脚本](../tools/package-win.mjs) 的默认值不同，请把环境变量 `SIGNTOOL` 设为本机 `signtool.exe` 的完整路径。

```powershell
npm.cmd install --prefix releases/build-tools postject@1.0.0-alpha.6
npm.cmd run package:win
```

在 `releases/<版本号>/` 中检查两个 Windows ZIP、DSH 插件 TGZ 和 `SHA256SUMS.txt`。重复打包会覆盖本机同版本的输出。脚本不使用发布者证书签名，也不会上传任何文件。

把任一 Windows 包完整解压后，可以用 `node --experimental-websocket tests/release.mjs 解压目录` 验证。DSH 的命令注册、服务启动与停止逻辑见 [插件测试](../tests/dsh-release.mjs)。

## 分享修改

请保留根目录的 [MIT 许可与署名](../LICENSE)，并随发行包保留第三方说明。字体的来源、修改记录及授权文件在 [阅读字体目录](../public/fonts/reader/SOURCES.md)。提交前请检查差异，避免带入本地书籍、画布备份、聊天记录、模型密钥和个人字体。
