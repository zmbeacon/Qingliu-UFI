![澄流 Qingliu · 随身 WiFi 工具 1.0.0](docs/images/cover.png)

# 澄流 · 本地助手

在一个本地面板里比较摆放位置、观察温度、整理用量。只使用页面已有的读数和手动选择的报表。

**[下载 1.0.0 使用包](https://github.com/zmbeacon/Qingliu-UFI/releases/download/v1.0.0/Qingliu-UFI-1.0.0.zip)**　·　[插件文件](dist/Qingliu-Local-1.0.0.txt)　·　[上手与回退](docs/guide.md)　·　[权限与数据](docs/privacy.md)　·　[验证记录](docs/checks.md)

## 先在电脑试一遍

1. 下载使用包并解压，双击 **`Start.html`**。想直接体验，打开 `dist/Preview.html`。
2. 确认顶部写着「非真机」。选「5G · 窗边」，在网络里记下 A。切到「5G · 室内」，点「取样」，再记下 B。
3. 在流量里输入 `15` 并保存预算。试着切换到复杂模式，再切回来，核对是否保留了预算。

> 预览页使用虚构数据，无需登录或连接随身 WiFi。GitHub 的文件查看页不会直接运行预览，需先下载到本机。设备管理器只接受单个插件 TXT。

## 四个工作区

| 工作区 | 打开后可以做什么 |
| --- | --- |
| 网络 | 对照两个摆放位置的接收功率与信噪比，导出样本 |
| 状态 | 看温度、内存、处理器与核心频率，按需要打开页面提醒 |
| 流量 | 设置月预算，保存区间，导入九列 CSV 并整理匿名排行 |
| 维护 | 检查页面提供了哪些字段，导出不带设备标识的兼容性摘要 |

**一个 TXT，四个工作区。** 插件不会主动请求设备接口。收起或隐藏页面时暂停采样，不启用调试或改变设备设置。

## 界面预览

![使用离线示例对比窗边与室内的信号](docs/images/signal.png)

[查看手机界面](docs/images/mobile.png) · [查看复杂模式](docs/images/vitals.png)

## 使用边界

仅在隔离模拟环境验证。35 项静态与单元测试，17 组浏览器操作，96 次布局检查。未在实机、全部固件或未来 UFI 版本中验证。

不需要 Root，不检查或修改系统更新。已有管理页和其他脚本的行为不受本项目控制。需要保持设备原状时，只使用离线预览。

## 开发与版本

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

[开发与模拟测试](docs/development.md)　·　[版本记录](CHANGELOG.md)　·　[校验摘要](SHA256SUMS.txt)　·　[第三方许可](THIRD_PARTY_NOTICES.md)
