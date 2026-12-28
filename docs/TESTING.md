# 测试与验收记录

本轮在不同层次做了验证。每层能证明的内容不同，不能互相替代。

## 自动检查（2026-12-28）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| `node tests/run.cjs` | 222 项通过，0 项失败 | 原逻辑、复习、统计、备份、多窗口、每日任务、离线缓存模拟；完整输出见 `artifacts/unit-tests.log` |
| `node tests/run.cjs --browser-only=staff,daily,motion,singing,harmony` | 5 项通过 | 原五线谱、每日任务、动画与导航、模唱、和声练唱浏览器检查，320 / 390 / 900px；见 `artifacts/browser-tests.log` 与 `browser-tests-2.log` |
| `python tests/test_ui_embedded.py` | 手机 390px、平板 900px 通过 | 登录/答题/撤销/统计/清空入口的无服务器页面检查；见 `artifacts/ui-embedded.log` |
| `python tests/test_pwa_integration.py`（本地静态服务） | 通过 | 四首歌离线、服务缓存、关闭重开、备份下载、IDB 记录和每日任务；见 `artifacts/pwa-integration.log` |
| `node tests/android-e2e.cjs` | 8 组通过 | Android 桥模拟、7 个模块、导出→清空→导入→重载、硬件返回调用、媒体命令、五档视口；见 `artifacts/final/browser-e2e.txt` |
| `gradlew assembleRelease` | 成功 | 产出 212 MB 的签名 APK；见 `artifacts/build-final.log` |
| `apksigner verify` / `zipalign -c` | 通过 | v2 签名、4 字节对齐；详见 `artifacts/apk-verification.txt` |
| APK 资源与站点文件逐项哈希比对 | 152 个运行时站点文件逐字节一致 | 源目录共 154 个文件，`vendor/.gitkeep` 与更新说明文本不参与运行，未进 APK；其余 0 缺失、0 差异 |

原来的 7 项浏览器检查中，另有 `ui` 与 `pwa` 两项用 Python 运行，已各自执行并通过；其余 5 项通过 Node 入口执行。`test_staff_interval.cjs` 用来验证符干方向、界限、间距与自动切换；第一次运行发现原要求 28px 间距而新主题只留了 20px，已恢复为 32px 后重跑通过。

## Android 自动验收（`tests/android-e2e.cjs`）

该脚本用 Playwright 启动 Chromium，并在页面载入前注入一个只记录调用的 `TonaloomAndroid` 对象，用桌面浏览器验证 APK 中同一份前端代码：

1. 浅色主题生效；7 个训练入口；APK 内版本显示 `3.0.0 / 安卓版`；没有横向溢出。
2. 和声音程、旋律音程、音符辨认、音程辨认、模唱、和声练唱、调内和弦逐项进入并返回。
3. 和声音程答一题 → 读取 IndexedDB → 导出 JSON → 清空本类别 → 以文件选择方式导入 → 页面重载 → `interval-trainer-review-v1` 逐字节恢复，数据库名/对象仓库不变。
4. `TonaloomHandleBack()`：设置抽屉 → 练习页 → 主页逐层返回；主页返回 `false`，交给 Android 处理 2.2 秒双击退出。
5. 和声练唱：真实音频播放后桥接收到 `playing=true`、标题「在他乡」、时长与进度；暂停、播放、跳转 8 秒、停止、离开时释放均通过。
6. 320×640、360×740、390×844、768×1024、1280×900：主页、练习、设置、统计均无横向溢出；统计摘要按 2 列或 4 列重排；设置抽屉均小于视口。
7. 契约检查：`interval-trainer-offline`、`settings-and-history`、数据库版本 1、`interval-trainer-backup` 版本 3、`interval-trainer-review-v1` 均未改。

## 原生打包检查

- `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2，单一签名者 `CN=Tonaloom`。
- 证书 SHA-256：`6c6d2ecc4bacfbb3241b388eb854b68aac6c98a6c90805815d3d7b03473aa8d3`。
- `zipalign -c -P 16 4`：退出码 0。
- APK 的 `classes.dex` 内包含 `com.tonaloom.app.MainActivity` 与 `com.tonaloom.app.PlaybackService`。
- `assets` 含 108 个 WAV、VexFlow、IndexedDB 引擎、完整站点；`assets/index.html` 的 SHA-256 与工作区一致。
- 清单权限：`INTERNET`、`RECORD_AUDIO`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`。

## 未完成的验证

**没有在本环境中把 APK 安装到真实 Android 设备或可启动的 Android 模拟器。**

- 本机 Windows 虚拟化固件已开启，但未安装可用的 Android Emulator Hypervisor Driver；启用 Windows Hypervisor Platform 需要重启，未擅自重启。
- 尝试强制软件 CPU 模拟时，模拟器进程在启动阶段以 `0xC0000005` 退出。
- 因此，以下内容尚需在手机上确认：实际安装/启动、系统麦克风授权与模唱接收、通知与锁屏媒体控制、后台持续播放、系统文件选择器的真实界面，以及厂商对安全区和字体缩放的差异。
- 浏览器内的模拟麦克风检查（原 `test_singing_browser.cjs`）通过，不等同于真机麦克风。
- `gradlew lintRelease` 任务可完成，仍有三类非阻断提示：自适应图标必须放在 v26 目录的旧提示、`enableOnBackInvokedCallback` 仅 API33+ 生效的提示、根布局背景可能重绘的提示。本机 SDK 路径未被纳入版本控制。

建议安装后的第一轮手动检查：

1. 从主页进入每个模块一次，确认返回键和主页双击退出。
2. 和声练唱：播放《在他乡》，确认三轨音量、静音、拖动进度、锁屏控制、切到后台后继续播放。
3. 模唱：允许麦克风，确认首次系统授权出现，播放钢琴后可以收音。
4. 练习统计 → 导出一次备份 → 导入旧 PWA 备份 → 再查看各模块摘要与日历。

## 运行环境

- Android 工程：JDK 17、Android SDK Platform 36、Build-Tools 36.0.0、Gradle 8.14.3、Android Gradle Plugin 8.13.0。
- 浏览器测试：Playwright 1.66 alpha（Node 端）、Python Playwright 1.56.0；Chromium 1260 可用。
- 测试数据来自隔离的内存或临时浏览器上下文，不读取任何日常浏览器资料。
