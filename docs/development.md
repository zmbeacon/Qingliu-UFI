# 构建与开发

`src/catalog.mjs` 定义四个独立入口。`build.mjs` 按入口单独打包，样式随组件内嵌。模拟页嵌入与 TXT 中逐字节相同的脚本，再配上单独的虚构数据源。

| 代码 | 职责 |
| --- | --- |
| `main.mjs`、`data.mjs`、`main.css` | 生命周期、双界面、偏好、数据校验 |
| `views.mjs`、`details.mjs`、`spots.mjs`、`vitals.mjs` | 位置对照、周边信号、温度、核心频率与页面提醒 |
| `traffic*.mjs`、`ledger-log.mjs`、`plain-log.mjs` | 整机账本、旧格式、单位换算、日志分类 |
| `diagnostics.mjs`、`inventory.mjs`、`difference.mjs` | 状态核对、文件清点与匿名差异 |
| `host.mjs`、`device-read.mjs` | 宿主契约与受限的普通读取模板 |
| `preview.html`、`demo.mjs`、`traffic-demo.mjs` | 仅供本机预览的模拟器与样例 |

## 环境与构建

使用 Node.js 26 和 npm。以下命令在仓库根目录执行，无需连接设备。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

构建只依赖锁文件指定的 esbuild。首次安装开发依赖可能需要访问 npm。已有完整缓存时可在 `npm ci` 后加 `--offline`。使用成品和离线体验页无需安装 Node.js。

输出目录为 `dist/`。只向插件管理器提供正式 TXT。构建时不会安装到设备。

## 模拟检查

额外准备 Playwright 1.62.1 和桌面 Chrome 或 Chromium。可在独立开发工具目录准备 Playwright，把 `NODE_PATH` 设为该目录的 node_modules。使用已有的 Chrome 时，设置 `CHROME_PATH` 指向浏览器程序。测试脚本不下载浏览器。

```sh
node test/run-suite.mjs
```

测试在隔离的本地文件环境进行。不要把真实配置、设备报表或地址加入仓库。临时产物仅在 `qa/`，不属于发布清单。

单独运行 `node test/soak.mjs` 可以执行默认 6 分钟的实时时钟模拟，先完成构建。模拟基于离线预览副本，按页面可见状态检查采样、区间记录和销毁。

## 兼容性

新版本的宿主页面可能改变字段、权限或作用域。修改适配层前先用虚构数据补测试。对无法识别的字段应保留未知状态，拒绝的操作不应自动重试或改用更高权限。

[验证记录](checks.md) · [第三方许可](../THIRD_PARTY_NOTICES.md)
