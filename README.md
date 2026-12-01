# MultiChrome Android

**简体中文** | [English](README.en.md)

本文档提供中英文版本，应用界面目前为简体中文。

在安卓设备上管理多个网站和账号，为每个账号空间提供独立的应用内浏览器。MultiChrome Android 与 Windows PC 版是同级、独立维护的项目，共用管理模型和加密配置格式，安卓端使用 Kotlin、Android System WebView 和 React 实现。

[下载 APK](https://github.com/gushiyu01/multi_account/releases/latest) · [v1.0.4 发布说明](https://github.com/gushiyu01/multi_account/releases/tag/v1.0.4) · [构建与测试](https://github.com/gushiyu01/multi_account/actions/workflows/android.yml)

## 主要功能

- **网站与账号管理**：管理网站空间、账号空间和账号入口，支持名称、备注、标签、搜索及快捷网址。
- **独立登录环境**：不同账号空间使用不同 WebView Profile；同一空间内的多个标签页共享该空间的 Cookie 和网站存储。
- **应用内多标签浏览器**：支持新建、切换、关闭标签，网页前进、后退、刷新和网址跳转。
- **全屏与悬浮工具**：沉浸式全屏浏览，拖动悬浮按钮调整位置，点击展开工具面板；支持窄屏、旋转后的布局调整和键盘避让。
- **会话恢复与关闭清理**：Android 重建浏览器页面后恢复已保存的标签网址；主动关闭浏览器时清空标签并移除对应后台任务，保留登录数据。
- **PC 配置迁移**：导入、导出密码加密的 `.multichrome` 文件，导入前预览，并选择“保留本机配置”或“使用导入配置”处理冲突。

## 安装与升级

1. 从 [Releases](https://github.com/gushiyu01/multi_account/releases/latest) 下载 `MultiChrome-Android-v*.apk`。
2. 在安卓设备上打开 APK；按系统提示允许当前文件来源安装应用。
3. 安装后进入应用设置，查看应用内浏览器的可用状态和 WebView 版本。

最低系统版本为 **Android 8.0（API 26）**。浏览器还要求设备的 Android System WebView 支持 **`MULTI_PROFILE`**，仅满足系统版本要求并不代表浏览器可用。不支持时，应用会提示更新 WebView，并拒绝打开网页以避免账号串号。

正式版沿用固定签名。**v1.0.1 及之后的正式签名版可直接覆盖升级并保留应用数据**，无需先卸载。早期 CI Debug 包使用的临时签名未保留，迁移到正式版需要卸载一次；卸载会清除本地配置和登录数据，可先导出管理配置。

## 快速使用

1. 添加常用网站，例如 GitHub。
2. 创建“个人”“工作”等账号空间，并为其添加网站账号入口。
3. 打开账号入口，在该空间的应用内浏览器中手动登录。
4. 在同一空间内打开其他网站或快捷网址，继续使用该空间的登录环境。
5. 点击悬浮按钮打开工具面板；“管理”按钮会关闭当前空间的浏览器并返回管理界面。

网站空间用于分类；**账号空间决定登录环境的隔离边界**。账号入口是网站与账号空间之间的管理记录，不会自动填入账号密码。

全屏浏览时，可从屏幕边缘滑动临时显示系统栏。返回操作会依次处理键盘、展开的工具面板和网页历史；当前页面没有后退历史时，返回管理界面并关闭该空间的浏览器。

| 操作 | 标签与后台任务 | Cookie 与登录数据 |
| --- | --- | --- |
| 切换标签或暂时切到其他应用 | 保留会话；Android 重建页面时恢复保存的网址 | 保留 |
| 主动关闭浏览器或通过“管理”返回 | 清空该空间标签并移除对应后台任务 | 保留 |
| 删除账号空间 | 关闭该空间浏览器并删除管理记录 | 删除对应 Profile 的浏览数据 |

恢复的是标签网址，不保证恢复网页表单、滚动位置或完整浏览历史；登录是否仍有效由网站决定。

### GitHub 等网站的授权登录

在某个账号空间内登录 GitHub 后，如果其他网站的 GitHub 授权页面仍在同一空间内打开，就可以利用该空间已有的 GitHub 会话。首次授权、重新验证或双重验证仍由 GitHub 决定；部分网站也可能限制嵌入式浏览器登录。

不同账号空间、设备上的 Chrome 浏览器及 PC 版之间，不会自动共享登录状态。

## 与 PC 版交换配置

两端兼容当前版本 1 的 `.multichrome` 加密配置格式。在 PC 版的应用设置中导出配置，然后在安卓端打开“应用设置 → 导入配置”，输入导出时设置的密码，点击“选择文件并预览”，选择文件后预览并确认合并。安卓导出的同格式配置也可用于 PC 版。

配置文件包含网站空间、账号空间及其备注和标签、账号入口、快捷网址等管理信息。**它不包含 Cookie、网站存储、登录状态或浏览器数据**，也不会迁移 Chrome 程序路径等本机设置。迁移后需在新设备上重新登录网站。

“保留本机配置（推荐）”保留已有本地记录，仅添加新记录；“使用导入配置”按导入记录处理字段冲突，并保留其他本地记录。导入采用合并方式，不会清空本地配置后整体替换。选择文件时可停留等待，处理超时从选定文件后才开始计时。

## 自动构建与测试

[GitHub Actions 工作流](.github/workflows/android.yml) 在推送、Pull Request 或手动触发时执行：

1. 安装 Web 依赖，运行测试、TypeScript 检查并构建 React 资源。
2. 运行 Android 单元测试，生成 Debug APK 和设备测试 APK。
3. 在支持 KVM 的 Linux Runner 上启动 Android 16 / API 36 Google APIs x86_64 模拟器，执行浏览器回归测试。
4. 上传测试报告；全部通过后上传 `multichrome-android-debug` APK 构建产物。

设备测试结果缺失、失败或跳过都会阻止测试门禁通过。测试报告会在失败时继续上传，工作流摘要会列出设备测试结果。

**v1.0.4 的验证结果**：74 项 Web 测试、13 项 Android 单元测试、6 项 Android 16 模拟器回归全部通过，零跳过。设备回归覆盖外部跳转限制、初始化失败后的安全销毁、重建不重复开标签、返回管理页并清空标签、窄屏及键盘避让、旧标签动画恢复。返回测试调用返回分发器，键盘与刘海屏布局使用模拟 Insets；这些测试不能替代真机上的系统手势、软键盘和厂商兼容性验证。

### 发布签名 APK

推送 `v*` 标签后，发布任务会等待上述测试通过，再构建正式 APK、验证签名证书，并把 APK 上传到 GitHub Release。CI 使用以下仓库 Actions Secrets：

| Secret | 用途 |
| --- | --- |
| `MULTICHROME_RELEASE_KEYSTORE_B64` | Base64 编码的签名密钥库 |
| `MULTICHROME_RELEASE_STORE_PASSWORD` | 密钥库密码 |
| `MULTICHROME_RELEASE_KEY_ALIAS` | 签名密钥别名 |
| `MULTICHROME_RELEASE_KEY_PASSWORD` | 签名密钥密码 |

维护此应用时，应安全备份并持续使用同一签名密钥和应用 ID，同时递增 `versionCode`。工作流会核对固定的证书 SHA-256，以保护覆盖升级兼容性；Fork 项目如使用自己的签名，需配置自己的 Secrets 和对应的证书校验值。

## 开发说明

安卓编译与打包通过 GitHub Actions 执行。当前 CI 工具链为 Node.js 24、JDK 17、Gradle 9.6.0、Android SDK API 36 和 Build Tools 36.0.0。

可在本地检查 Web 部分：

```sh
npm ci --prefix web
npm test --prefix web
npm run build --prefix web
```

Web 构建会先执行 TypeScript 检查，再把管理界面写入 `app/src/main/assets/web/`，供 Android 应用加载；生成文件不提交到 Git。

```text
app/src/main/          Kotlin 原生宿主、WebView 浏览器与数据处理
app/src/test/          Android JVM 单元测试
app/src/androidTest/   Android 设备回归测试
web/src/renderer/     React 管理界面与安卓桥接
web/src/shared/       数据模型、校验与配置合并逻辑
web/tests/            Web 回归测试
.github/workflows/    自动测试、APK 构建与签名发布
docs/plans/           迁移设计与修复计划
```

安卓端使用 Android WebView，不依赖设备安装的 Chrome。PC 版的 Chrome 内存节省、Windows 窗口控制和程序路径设置不适用于安卓；网页内存由 Android 管理。

两个项目分别维护。安卓端最初从 PC 版复制了 React 界面和共享 TypeScript 代码，后续公共逻辑变更需要主动同步，不会自动跟随 PC 仓库更新。

设计背景见 [安卓迁移计划](docs/plans/2026-11-30-android-port.md) 和 [v1.0.4 审查修复计划](docs/plans/2026-12-01-review-fixes.md)。
