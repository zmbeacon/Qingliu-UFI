![澄流 Qingliu · 随身 WiFi 工具 2.0.0](docs/images/cover.png)

# 澄流 · 随身 WiFi 插件

想找到信号更好的位置，或查清本月流量花在哪里？从下面四款 UFI-TOOLS 插件里选一款就能开始。

**[下载 2.0.0 使用包](https://github.com/zmbeacon/Qingliu-UFI/releases/download/v2.0.0/Qingliu-UFI-2.0.0.zip)**　·　[插件文件](dist/plugins)　·　[上手与回退](docs/guide.md)　·　[权限与数据](docs/privacy.md)　·　[验证记录](docs/checks.md)

## 先在电脑试一遍

1. 下载使用包并解压，双击 **`Start.html`**。想直接体验，打开 `dist/Preview.html`。
2. 确认顶部写着「非真机」。选「5G · 窗边」，在信号与网络里记下 A。切到「5G · 房间里」，点「取样」，再记下 B。
3. 在流量账本里输入 `15` 并保存预算。试着切换到复杂模式，再切回来，核对是否保留了预算。

> 预览页使用虚构数据，无需登录或连接随身 WiFi。GitHub 的文件查看页不会直接运行预览，需先下载到本机。设备管理器只接受单个插件 TXT。

## 按用途选择插件

| 独立插件 | 适合做什么 | 对设备设置的影响 |
| --- | --- | --- |
| [01　信号与网络](dist/plugins/澄流-01-信号与网络-2.0.0.txt) | 对比窗边与室内，连续采样 5 次取中位数，查看邻区 | 只读，不切网、不锁频 |
| [02　温度与性能](dist/plugins/澄流-02-温度与性能-2.0.0.txt) | 查看温区、核心和内存，设置两档提醒与页面灯色 | 普通性能模式和机身指示灯总开关需另行确认 |
| [04　流量账本](dist/plugins/澄流-04-流量账本-2.0.0.txt) | 查整机日账、记录区间、按设备整理旧报表、换算限值 | 不修改计量、限速或服务 |
| [05　连接与诊断](dist/plugins/澄流-05-连接与诊断-2.0.0.txt) | 核对 USB、调试标记与连接数，对比两份插件导出 | 不开启调试，不执行所选文件 |

编号沿用原有文件标识。四款各自独立，没有安装顺序。每款都能在简单与复杂界面之间切换，切换时保留当前数据和设置。

## 界面预览

![使用离线示例对比窗边与室内的信号](docs/images/signal.png)

| 温度与性能 · 复杂模式 | 流量账本 · 简单模式 |
| :---: | :---: |
| [![多核与温度视图](docs/images/vitals.png)](docs/images/vitals.png) | [![月预算与用量视图](docs/images/usage.png)](docs/images/usage.png) |

[查看手机界面](docs/images/mobile.png) · [查看连接诊断](docs/images/diagnosis.png)

## 使用边界

仅在隔离模拟环境验证。110 项静态与单元测试，15 种插件装载组合，23 组综合操作，另有 6 组专项操作和 7 组故障模拟。未在实机、全部固件或未来 UFI 版本中验证。

不需要 Root，不检查或修改系统更新。已有管理页和其他脚本的行为不受本项目控制。需要保持设备原状时，只使用离线预览。

## 开发与版本

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

[开发与模拟测试](docs/development.md)　·　[版本记录](CHANGELOG.md)　·　[校验摘要](SHA256SUMS.txt)　·　[第三方许可](THIRD_PARTY_NOTICES.md)
