# 来源与第三方许可

澄流是独立实现的 UFI-TOOLS 网页插件。图标、界面、示例数据与预览均来自本项目。截图取自本版的离线模拟页，所有读数均为合成示例。

| 项目 | 用途 | 许可及随附文件 |
| --- | --- | --- |
| [UFI-TOOLS](https://github.com/kanoqwq/UFI-TOOLS) | 参照插件边界、页面字段与导入行为，未捆绑主程序 | [MIT 原文](vendor/UFI-TOOLS-MIT.txt) |
| [esbuild 0.25.12](https://github.com/evanw/esbuild/tree/v0.25.12) | 构建时打包网页组件 | [MIT 原文](vendor/esbuild-MIT.txt)，插件中另保留声明 |
| [Node.js](https://github.com/nodejs/node) | 本地构建和测试环境 | 按上游各组件许可，运行时本身未随项目分发 |
| [Playwright](https://github.com/microsoft/playwright) | 只用于开发时的隔离浏览器模拟 | Apache-2.0，测试框架与浏览器未随项目分发 |

## 互操作参考

- [插件装载和文件导入](https://github.com/kanoqwq/UFI-TOOLS/blob/e38a2c4566a2e79f4be665639209c15501afd9f8/app/frontEnd/public/script/main.js#L5787-L5849)
- [页面数据来源](https://github.com/kanoqwq/UFI-TOOLS/blob/e38a2c4566a2e79f4be665639209c15501afd9f8/app/frontEnd/public/script/requests.js#L411-L450)
- [传感器与处理器字段](https://github.com/kanoqwq/UFI-TOOLS/blob/e38a2c4566a2e79f4be665639209c15501afd9f8/app/src/main/java/com/minikano/f50_sms/utils/DeviceInfo.kt#L85-L145)

旧格式只用于文件互操作。仓库未分发第三方插件脚本、设备固件、管理软件或统计引擎。引用资料只用于核对接口。使用插件无需打开上述链接。

这些第三方许可分别适用于对应材料，不代表整个项目采用同一许可证。
