# 构建与开发

单个入口 `src/main.mjs` 负责四个工作区。`src/data.mjs` 处理已有页面读数，`src/views.mjs` 管理信号、状态与维护界面，`src/traffic.mjs` 负责预算、快照、归档和报表。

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



## 兼容性

新版本的宿主页面可能改变字段、权限或作用域。修改适配层前先用虚构数据补测试。对无法识别的字段应保留未知状态，拒绝的操作不应自动重试或改用更高权限。

[验证记录](checks.md) · [第三方许可](../THIRD_PARTY_NOTICES.md)
