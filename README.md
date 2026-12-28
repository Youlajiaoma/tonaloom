# Tonaloom · Android 离线版

Tonaloom 的 Android 重写版（3.0.1）：把原 [interval-trainer](https://github.com/Youlajiaoma/interval-trainer) PWA 的完整练习能力装进一个离线 APK。**练习规则、出题、判分、统计、间隔复习和记录格式保持原样；界面改为浅色、低饱和度的极简风格；导出与导入改成 Android 原生文件流程。**

**[下载 Tonaloom v3.0.1 Android APK](../../releases/latest)**（GitHub Releases）· 约 212 MB（108 段 WAV 已全部放进安装包；本机安装包在 [artifacts/Tonaloom-v3.0.1-android.apk](artifacts/Tonaloom-v3.0.1-android.apk)）

> **如果你安装过 3.0.0 并遇到点击闪退：直接安装 3.0.1 覆盖即可，不要卸载**（同一包名、同一签名，版本号更高）。3.0.0 的问题是 WebView 读取本地页面时资源流被提前关闭，3.0.1 已修复。本版已在 Android 15 模拟器上实际完成覆盖安装、冷启动、答题、统计、导出/导入、返回键、通知媒体控制和后台播放验证；详细记录见 [测试与验收记录](docs/TESTING.md)。

## 3.0.1 修复说明

- **闪退原因**：WebView 拦截离线资源请求后，原生代码用 `try-with-resources` 提前关闭了 `AssetInputStream`；Chromium 在后台线程读取时抛出 `IllegalStateException: AssetInputStream is closed`，导致整个进程退出。
- **修复方式**：把输入流所有权交给 `WebResourceResponse`，仅在构造响应失败时由应用关闭。现在首页、练习、统计和导入重载都能正常加载。
- **顺带改进**：和声练唱的音频准备从「首次打开应用时解码全部歌曲」改为「进入和声练唱时准备」，减少冷启动负担；媒体通知的进度同步限频到约 1 秒一次，并去掉了单曲中重复的艺人行。

## 安装与升级

- 支持 Android 8.0（API 26）及以上；目标版本 Android 16（API 36）。
- 把 APK 传到手机后点击安装，按提示允许「安装未知应用」。包名是 `com.tonaloom.app`，与应用商店/其他应用不冲突。
- 以后升级时，**直接覆盖安装新 APK，不要先卸载**。卸载或「清除应用数据」会删掉 APK 本地的练习记录。
- 如果你已安装有闪退问题的 3.0.0，也请直接覆盖安装 3.0.1；**不要先卸载 3.0.0**，否则已写入 APK 的数据会一起被删除。
- 本轮 APK 使用项目自带签名密钥签署；以后重新打包请保留 `android/keystore/` 与 `android/keystore.properties`，否则 Android 会拒绝覆盖安装。详见 [签名与升级](#签名与升级)。

## 旧记录怎么放进 APK

原 PWA 的成绩保存在浏览器本地；新 APK 有独立的 Android 应用数据目录，**不会自动读取旧网页里的记录**。请在你导出旧记录后，按下面步骤导入：

1. 在旧 PWA 进入 **练习统计 → 数据备份与管理 → 导出 JSON 备份**。
2. 在新 APK 主页点 **练习统计**，展开 **数据备份与管理**。
3. 点 **导入备份**，在系统文件选择器中选中旧 `.json` 备份，并确认覆盖。
4. 导入完成后应用会自动重载，记录、设置、每日任务和复习安排恢复。

新 APK 导出也用同一条路径；导出时会打开 Android 的「存储到」界面选择保存位置。备份格式仍是 `interval-trainer-backup` 第 3 版，可导入第 1～3 版。更完整的说明与注意事项见 [把旧练习记录放进 Android 版](docs/DATA_MIGRATION.md)。

## 功能清单

| 模块 | 保留下来的能力 |
| --- | --- |
| 和声音程 | 13 种音程、音区范围、音量/时长、分开听、答错误触撤销、显示答案、可选二次确认、每日任务 |
| 旋律音程 | 12 种音程、上下行分别记录、钢琴/古典吉他/中音萨克斯/长笛原录音、方向切换 |
| 音符辨认 | 20 音一组、高/低/混合谱号、音域与升降号设置、可弹奏键盘、答错重答、连组进度 |
| 音程辨认 | 10 题一组、高/低音谱号混排、首次答对统计、错题染色、自动切题、未完成题组恢复 |
| 模唱 | 钢琴完整播放后请求麦克风、实时音高曲线、自然抖动与整八度容忍、答对自动停录、音域/音量/每日任务设置 |
| 和声练唱 | 4 首歌曲全部离线、三轨同步播放、独立 0～100% 音量与 M 静音、固定循环、拖动时静音、本地混音缓存 |
| 调内和弦 | 30 张闪卡、级数→和弦/反向、15 个调多选、自动下一张、每日任务与统计 |
| 统计与复习 | 6 个统计项目切换、4 项摘要、练习日历与单日明细、间隔复习、错题和到期复习优先、JSON 备份管理 |

Android 原生层另外补齐了：离线资源代理、硬件返回逐层退出与主页 2.2 秒双击提示、系统文件选择/保存、运行时麦克风授权、前台媒体播放服务、通知栏与锁屏媒体控制。Web 端原有的 PWA 安装与 Service Worker 能力仍在浏览器版本中保留；APK 内不注册 Service Worker，所有文件直接从安装包读取，断网可用。

## 界面

纸白 `#F4F3EE`、鼠尾草绿 `#506B5C`、深灰绿文字 `#28352F` 与细线分隔；手机上主页收成三组列表，答题区是一张连续的「答题纸」，设置抽屉保留上下文。整套视觉在 [浅色极简界面](docs/UI_REDESIGN.md) 中说明。

| 手机主页 | 手机作答 | 设置抽屉 | 统计与备份 |
| --- | --- | --- | --- |
| ![手机主页](docs/screenshots/android-390-home.png) | ![手机作答](docs/screenshots/android-390-harmonic.png) | ![设置抽屉](docs/screenshots/android-390-settings.png) | ![统计与备份](docs/screenshots/android-390-stats-backup.png) |

| 音符辨认 | 音程辨认 | 模唱 | 和声练唱 |
| --- | --- | --- | --- |
| ![音符辨认](docs/screenshots/android-390-sight.png) | ![音程辨认](docs/screenshots/android-390-staff.png) | ![模唱](docs/screenshots/android-390-singing.png) | ![和声练唱](docs/screenshots/android-390-harmonic-practice.png) |

桌面宽度：![桌面主页](docs/screenshots/android-1280-home.png)

## 记录系统没有变

- IndexedDB：数据库 `interval-trainer-offline`，对象仓库 `settings-and-history`，版本 `1`。
- 备份：标识 `interval-trainer-backup`，导出 `version: 3`，继续读取旧版 `1 / 2 / 3`；旧版本没有的模块保持 APK 内现状。
- 练习逻辑文件（`logic.js`、`review.js`、`statistics.js`、`storage.js`、`audio.js`、`pitch.js`、`sight.js`、`staff-interval.js`、`chord-degree*.js` 等）未改。
- 修改过的前端 JS 只做 Android 接入：导出走原生保存、返回键通知原生、和声练唱把播放状态同步给原生媒体通知、APK 内跳过 Service Worker 注册；没有改动答题分支、复习间隔或统计定义。
- APK 内使用的来源 `https://app.tonaloom.local/` 由 WebView 拦截并读取安装包资源，不访问公网；记录归属稳定。

## 工程结构

```
tonaloom-android/
├─ site/                    原 PWA 网站 + 新主题与 Android 接入
├─ android/                 原生 Android 工程（Java + WebView + 前台播放服务）
│  ├─ app/src/main/java/com/tonaloom/app/
│  │  ├─ MainActivity.java  离线资源代理、麦克风/文件选择器、导出、返回键
│  │  └─ PlaybackService.java MediaSession、媒体通知、前台服务
│  ├─ app/src/main/res/     浅色主题、图标、通知图标
│  └─ keystore/             本地更新签名密钥（请勿公开）
├─ tests/                   原测试 + android-e2e.cjs
├─ docs/                    迁移、界面、测试和上游 README
├─ artifacts/               最终 APK、截图、验收日志
└─ tools/                   截图与测试辅助脚本
```

Android 壳只依赖 Android SDK 本身，没有 Capacitor、Cordova 或第三方运行时库。API 26～36 使用同一个工程；原生能力见 [测试与验收记录](docs/TESTING.md)。

## 从源码构建

前置：JDK 17、Android SDK（Platform 36、Build-Tools 36.0.0）以及可用的 `ANDROID_HOME`（或用 Android Studio 打开 `android/`）。工程附带 Gradle Wrapper 8.14.3，首次使用 Wrapper 需要能取得对应 Gradle 发行包或已有本机缓存。

```powershell
cd android
.\gradlew.bat assembleRelease
# 产物：app\build\outputs\apk\release\app-release.apk
```

- `android/keystore.properties` 记录本地签名文件的相对路径、别名与口令。它和 `android/keystore/tonaloom-release.jks` 只应留在你的受控环境；**不要上传到公开仓库**。正式上架前请替换成自己的发布密钥，并妥善保存；更换密钥意味着旧 APK 不能直接覆盖升级。
- 若希望改 UI，修改 `site/theme.css` 顶部的色板和对应组件规则；HTML 结构、脚本和事件不用动。
- 若希望回退，原始上游压缩包/仓库可作为基线；本目录的 `docs/UPSTREAM_README.md` 保留了原 PWA 说明。本次没有修改上游 GitHub 仓库，也没有推送任何内容。

## 测试

在本机准备 Playwright 的 Chromium 后：

```powershell
node tests/run.cjs                                      # 222 通过 / 0 失败（当前本地验收）
node tests/android-e2e.cjs                              # 9 组 Android 桥接、响应式与崩溃回归验收
node tests/run.cjs --browser-only=staff,daily,motion,singing,harmony
python -B tests/test_ui_embedded.py
python -B tests/test_pwa_integration.py                 # 需本地静态服务与 PWA_TEST_URL
```

测试结果、Android 模拟器实测步骤与仍需真机确认的项目见 [测试与验收记录](docs/TESTING.md)。APK 的哈希、签名和资源核对结果在 `artifacts/apk-verification.txt`。

## 签名与升级

- 应用 ID：`com.tonaloom.app`；版本名 `3.0.1`，versionCode `2`。
- 当前签名证书：`CN=Tonaloom, OU=Android, O=Tonaloom, L=Local, ST=Local, C=CN`，RSA 2048，APK Signature Scheme v2。
- 证书 SHA-256：`6c6d2ecc4bacfbb3241b388eb854b68aac6c98a6c90805815d3d7b03473aa8d3`。
- 同一签名密钥签署的更高 versionCode APK 可以直接覆盖安装并保留 APK 内的 IndexedDB 数据。任何卸载重装前，请先在「练习统计」中导出一份 JSON 到应用之外。

## 许可证与资源

原项目程序与文档为 MIT，版权归 `Copyright (c) 2026 youlajiaoma`；第三方音频、乐器采样、VexFlow 字体的授权边界沿用上游，不因 APK 打包而改变。详见 `LICENSE`、`THIRD_PARTY_NOTICES.md` 以及 `site/` 中的各项许可说明。本次 UI 重写与 Android 原生壳不改变上游资源的许可条款。

## 发布到 GitHub 时注意

- APK 约 202 MiB，超过 GitHub 普通 Git 仓库单文件 100 MB 的上限，**不要提交进仓库**；请把 `artifacts/Tonaloom-v3.0.1-android.apk` 附到 GitHub Releases（单文件上限 2 GB），并创建标签 `v3.0.1`。README 顶部的下载按钮已指向本仓库的「最新 Release」。
- `android/keystore/`、`android/keystore.properties`、`artifacts/`、`node_modules/`、`tools/pydeps/` 已由 `.gitignore` 排除。**签名密钥和口令只留在自己的电脑上，绝不要强行加入 Git**，否则公开仓库后任何人都能用你的签名发布更新。
- 本仓库已经本地提交，尚未推送到任何远程仓库。
