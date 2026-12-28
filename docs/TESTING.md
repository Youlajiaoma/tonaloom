# 测试与验收记录

本轮在不同层次做了验证。每层能证明的内容不同，不能互相替代。**3.0.0 曾在真机/模拟器启动时闪退；3.0.1 已定位原因、修复，并在 Android 15 模拟器上实际安装通过。**

## 3.0.0 闪退：实际抓到的错误

在 Android 15（API 35）Google APIs x86_64 模拟器安装 3.0.0 后，冷启动 `TotalTime` 约 3.7 秒，随后进程退出。`adb logcat -b crash` 中的关键调用栈：

```text
E AndroidRuntime: FATAL EXCEPTION: ThreadPoolForeg
E AndroidRuntime: Process: com.tonaloom.app
E AndroidRuntime: Caused by: java.lang.IllegalStateException: AssetInputStream is closed
E AndroidRuntime:   at android.content.res.AssetManager$AssetInputStream.ensureOpen(...)
E AndroidRuntime:   at android.content.res.AssetManager$AssetInputStream.available(...)
E AndroidRuntime:   at org.chromium.components.embedder_support.util.InputStreamUtil.available(...)
```

**原因**：`MainActivity.shouldInterceptRequest()` 用 `try (InputStream stream = getAssets().open(...))` 打开离线页面资源，但把 `stream` 交给 `WebResourceResponse` 返回后，`try-with-resources` 立即关闭了它。Chromium 在后台线程读取响应体时拿到已关闭的流，异常沿 JNI 抛回宿主进程，整个应用退出。桌面 Chromium 与浏览器端测试不会走这段 Android 拦截代码，所以此前没有暴露。

**修复**：改为由 `WebResourceResponse` 接管输入流；只有构造响应失败时，`finally` 才关闭流。见 `android/app/src/main/java/com/tonaloom/app/MainActivity.java` 的 `shouldInterceptRequest()`。版本升至 **3.0.1（versionCode 2）**，与 3.0.0 使用同一签名，可直接覆盖安装。

## Android 15 模拟器实测（3.0.1）

环境：Windows 宿主机、Android Emulator 37.3.10（AEHD 2.2 驱动）、Android 15 Google APIs x86_64 系统镜像、Pixel 6 规格（1080×2400）、软件 GPU、`-no-window`。用 `adb` 真实点击、按键、截图，并用 `logcat`、`dumpsys` 核对系统状态，不是浏览器里的设备模拟。

| 实测项 | 结果 |
| --- | --- |
| 从 3.0.0 覆盖安装 3.0.1 | `adb install -r` 成功，应用数据保留；`versionName=3.0.1`, `versionCode=2` |
| 启动 | 冷启动约 1.2–1.4 秒返回 Activity 绘制完成；进程存活，crash 缓冲区无 FATAL，首页正确显示 3.0.1 |
| 答题 | 点「和声音程 → 纯一度」，界面变为答对 0/1、正确项着色、出现「误触」「下一题」 |
| 冷重启后记录 | `am force-stop` 再打开，练习统计显示答题总数 1、练习天数 1；IndexedDB 写入生效 |
| 设置抽屉 | 点齿轮出现侧栏；Android 硬件返回先关抽屉，再返回练习页，再回主页，应用不退出 |
| 主页双击退出 | 第一次返回显示原生 Toast「再按一次返回退出」；2.2 秒内第二次返回后顶层 Activity 回到桌面启动器 |
| 系统导出 | 点「导出 JSON 备份」打开 Android DocumentsUI「Save to Downloads」；保存后 `/sdcard/Download/音程听辨备份-2026-12-28.json` 为 4,712 字节；读取确认 `format=interval-trainer-backup`、`version=3`、`harmonic.totalAnswers=1` |
| 清空与导入 | 确认清空后统计归 0；点「导入备份」用系统文件选择器选回刚导出的文件，确认覆盖后页面重载，统计与 IndexedDB 中恢复为 1 |
| 和声练唱与通知 | 进入《在他乡》后系统弹出通知权限；允许后通知栏出现媒体卡片，点击暂停使 MediaSession 变为 `PAUSED(2)`、按钮变「播放」；再点恢复为 `PLAYING(3)` |
| 后台播放 | 在播放中按 Home 键退到后台，4 秒后媒体会话仍为 `PLAYING(3)`、播放位置由 10,855 ms 前进到 14,533 ms；`PlaybackService` 仍为 `isForeground=true`、类型 `0x2`（媒体播放） |
| 覆盖重装最终 3.0.1 包 | 再次 `adb install -r` 后，进程正常启动，统计仍显示 1，说明同一签名、同一应用 ID 可保留数据 |

截图与日志可在 `artifacts/` 查看：`emulator-3.0.1-home.png`、`emulator-answered.png`、`emulator-settings.png`、`emulator-export-picker.png`、`emulator-media-notification.png`、`emulator-restored-stats.png`、`emulator-final-stats.png`、`emulator-home-back1.png`、`emulator-export.json` 等。

**3.0.1 另外两项改进**：和声练唱的 12 段 WAV 不再在应用启动时全部解码，改为进入「和声练唱」目录时准备；系统媒体进度从每次 `timeupdate`（约 4 次/秒）限频为约 1 次/秒，并修正单曲通知里标题与艺人重复。浏览器自动化与实际模拟器播放都验证了这些改动。

## 自动检查（2026-12-28）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| `node tests/run.cjs` | 222 项通过，0 项失败 | 原逻辑、复习、统计、备份、多窗口、每日任务、离线缓存模拟；见 `artifacts/unit-tests.log` |
| `node tests/run.cjs --browser-only=staff,daily,motion,singing,harmony` | 5 项通过 | 原五线谱、每日任务、动画与导航、模唱、和声练唱浏览器检查；3.0.1 修改和声准备时机后另重跑 harmony、singing 仍通过，见 `browser-tests-3.0.1.log` |
| `python tests/test_ui_embedded.py` | 手机 390px、平板 900px 通过 | 答题/撤销/统计/清空入口的无服务器页面检查；见 `artifacts/ui-embedded.log` |
| `python tests/test_pwa_integration.py`（本地静态服务） | 通过 | 四首歌离线、服务缓存、关闭重开、备份下载、IDB 记录和每日任务；见 `artifacts/pwa-integration.log` |
| `node tests/android-e2e.cjs` | 9 组通过 | Android 桥模拟、7 个模块、导出→清空→导入→重载、硬件返回调用、媒体命令、五档视口、资源流回归锚点；见 `artifacts/android-e2e.log` 与 `artifacts/final/browser-e2e.txt` |
| `gradlew assembleRelease` | 成功 | 产出 212 MB 的签名 APK；见 `artifacts/build-3.0.1.log` |
| `apksigner verify` / `zipalign -c` | 通过 | v2 签名、4 字节对齐；详见 `artifacts/apk-verification.txt` |
| APK 资源与站点文件逐项哈希比对 | 运行时站点文件逐字节一致 | 源目录共 154 个文件，`vendor/.gitkeep` 与更新说明文本不参与运行，未进 APK；其余 0 缺失、0 差异 |

原项目 7 项浏览器检查中，5 项通过 Node 入口执行，`ui` 与 `pwa` 两项用 Python 运行；另补充了 `tests/android-e2e.cjs`。`test_staff_interval.cjs` 曾发现新主题把五线谱与选项间距从 28px 以上缩到 20px，已恢复为 32px 后重跑通过。

## Android 端浏览器验收（`tests/android-e2e.cjs`）

该脚本用 Playwright 启动 Chromium，并在页面载入前注入一个只记录调用的 `TonaloomAndroid` 对象，用桌面浏览器验证 APK 中同一份前端代码：

1. 浅色主题生效；7 个训练入口；APK 内版本显示 `3.0.1 / 安卓版`；没有横向溢出。
2. 和声音程、旋律音程、音符辨认、音程辨认、模唱、和声练唱、调内和弦逐项进入并返回。
3. 和声音程答一题 → 读取 IndexedDB → 导出 JSON → 清空本类别 → 以文件选择方式导入 → 页面重载 → `interval-trainer-review-v1` 逐字节恢复，数据库名/对象仓库不变。
4. `TonaloomHandleBack()`：设置抽屉 → 练习页 → 主页逐层返回；主页返回 `false`，交给 Android 处理 2.2 秒双击退出。
5. 和声练唱：真实音频播放后桥接收到 `playing=true`、标题「在他乡」、时长与进度；暂停、播放、跳转 8 秒、停止、离开时释放均通过。
6. 320×640、360×740、390×844、768×1024、1280×900：主页、练习、设置、统计均无横向溢出；统计摘要按 2 列或 4 列重排；设置抽屉均小于视口。
7. 契约检查：`interval-trainer-offline`、`settings-and-history`、数据库版本 1、`interval-trainer-backup` 版本 3、`interval-trainer-review-v1` 均未改。
8. 崩溃回归锚点：断言 `MainActivity.shouldInterceptRequest()` 不再使用会提前关闭资源的 `try (InputStream stream = getAssets().open(...))`，并保留把流所有权交给 `WebResourceResponse` 的写法。

## 原生打包检查

- `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2，单一签名者 `CN=Tonaloom`。
- 证书 SHA-256：`6c6d2ecc4bacfbb3241b388eb854b68aac6c98a6c90805815d3d7b03473aa8d3`。
- `zipalign -c -P 16 4`：退出码 0。
- APK 的 `classes.dex` 内包含 `com.tonaloom.app.MainActivity` 与 `com.tonaloom.app.PlaybackService`。
- `assets` 含 108 个 WAV、VexFlow、IndexedDB 引擎、完整站点；全部运行时站点文件与工作区哈希一致。
- 清单权限：`INTERNET`、`RECORD_AUDIO`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`。

## 仍需真机确认

Android 15 模拟器已证明安装、启动、答题、记录、导入导出、返回、媒体通知和后台播放可用；下面是模拟器不能替代的部分：

- **真实麦克风与模唱**：模拟器使用 `-no-audio`，没有验证真人声音采集与系统录音授权后的 WebView `getUserMedia` 表现。原项目的浏览器模拟麦克风测试通过，但不等同于真机。
- **锁屏界面本身**：已核对系统媒体会话、通知操作和后台播放状态；没有逐一测试各品牌锁屏样式与手势。
- **Android 8～14 与厂商系统**：只在 Android 15（API 35）系统镜像上运行；最低版本 26 与最高目标 36 由编译检查覆盖，未做全部版本实测。小米、华为等厂商的后台限制可能影响长时间后台播放。
- **外观差异**：不同厂商的状态栏、系统字体缩放和导航方式可能与模拟器不同。

建议安装 3.0.1 后先确认三件事：启动后主页是否出现、和声练唱能否在后台继续播放、模唱第一次播放钢琴后是否出现麦克风授权请求。

## 运行环境

- Android 工程：JDK 17、Android SDK Platform 36、Build-Tools 36.0.0、Gradle 8.14.3、Android Gradle Plugin 8.13.0。
- Android 模拟器：Emulator 37.3.10、AEHD 2.2、Android 15 Google APIs x86_64（API 35）。
- 浏览器测试：Playwright 1.66 alpha（Node 端）、Python Playwright 1.56.0；Chromium 1260。
- `gradlew lintRelease` 可完成，仍有非阻断提示：自适应图标放在 v26 目录的旧提示、`enableOnBackInvokedCallback` 仅 API33+ 生效的提示、根布局背景可能重绘的提示。本机 SDK 路径未纳入版本控制。
- 测试数据来自隔离的内存、临时浏览器上下文或测试模拟器，不读取日常浏览器资料。
