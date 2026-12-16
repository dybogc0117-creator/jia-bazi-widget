# 甲 · 八字小组件

桌面上的极简八字卡片，显示当前时刻的年、月、日、时四柱。单击卡片可查看合盘、万年历和个人命盘。支持 Windows 与 macOS，可在四柱卡、胶囊横条和极简日柱之间切换。

由 **diony（小狄）** 设计与开发。应用基于 Tauri 2、Svelte 5、TypeScript 和 Rust，使用 [lunar-javascript](https://github.com/6tail/lunar-javascript) 排盘。

## 下载安装包

前往 [最新正式版](https://github.com/dybogc0117-creator/jia-bazi-widget/releases/latest) 的 **Assets** 下载适合的安装包。

| 平台 | 文件 | 安装方式 |
|---|---|---|
| Windows x64 | `Jia-Bazi-Widget_*_x64-setup.exe` | 运行安装向导（支持原地覆盖升级，保留配置） |
| macOS 通用版（Apple Silicon 和 Intel） | `Jia-Bazi-Widget_*_universal.dmg` | 打开磁盘映像，将应用拖到「应用程序」 |

> **首次下载 / 安装提示放行说明**（个人开源软件，尚未购买商业代码签名证书）：
> - **Windows 浏览器拦截**：Edge 点下载提示 `...` →「保留」→「显示更多」→「仍然保留」；Chrome 在下载栏或 `Ctrl+J` 点「保留危险文件」。
> - **Windows SmartScreen 蓝色弹窗**：点「更多信息」→「仍要运行」即可。
> - **macOS 提示无法验证开发者**：打开「系统设置 → 隐私与安全性」，底部点「仍要打开」。

## v0.2.0 更新

- **旺衰与喜用**　打开「命盘」，悬停右上角的日主标签可查看得令、得地、得势分值和取用说明。点击标签可手动选择一至两种喜用五行，点「恢复自动」回到自动推算。更换出生时间后会重新推算。
- **合盘关系**　默认只显示合、冲。点击合盘中的「+ 刑害三合」，或在右键菜单的「外观与排版 → 显示细节」里开启「刑害三合」，即可查看刑、害、三合与半合。悬停标签可同时点亮两盘中参与该关系的字。
- **逐柱神煞**　在「命盘」里展开「神煞」，悬停名称可读白话释义。新增童子煞、天赦、三奇贵人、学堂、词馆、德秀贵人、红艳煞、天医、福星贵人和灾煞。
- **macOS 壁纸磨砂**　卡片、详情和菜单按各显示器的壁纸位置对齐。开启「跟随背景明暗」后，应用从缓存的壁纸缩略图采样，无需录屏权限。动态壁纸取静态帧，无可用图片时使用背景色。Windows 继续使用原生实时毛玻璃。

### 吉、平、静如何计算

原局得令占 40 分、得地占 30 分、得势占 30 分，合局最多加减 6 分，总分限制在 0–100。藏干按本气、中气、余气 6∶3∶1 的比例分配，独藏和双藏按实际藏干归一。取用时结合日主强弱、从格条件和冬夏调候。

流日评分以日柱天干和地支的喜忌为主，分别占这一部分的 45% 和 55%，再结合与命盘的关系修正。开启扩展关系后，刑、害、三合与半合也参与修正。时辰单独评分。每日 23 点换日，小卡片、合盘、万年历和菜单缩略图共享同一套规则。

以上为传统文化参考，便于了解排盘规则。

## 开发

开发环境建议使用 Node.js 24 和稳定版 Rust。Windows 需安装 VS Build Tools 的 C++ 工作负载，macOS 需安装 Xcode 命令行工具。

在项目根目录安装依赖，然后运行开发版。Windows 安装依赖后也可双击 `启动开发版.bat`。

```bash
npm ci
npm run tauri dev
```

### 测试与构建

```bash
npm test
npx svelte-check --tsconfig ./tsconfig.json --threshold error
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run tauri build -- --no-bundle
```

Windows 本地执行 `npm run tauri build -- --bundles nsis` 可生成安装包，默认输出到 `src-tauri/target/release/bundle/nsis`。推送与应用版本一致的 `v*` 标签后，[发布工作流](.github/workflows/release.yml) 会构建并上传 Windows x64 安装包和 macOS 通用版磁盘映像。

## 目录

```
src/
  lib/
    spring.ts        物理弹簧引擎 + 动效令牌（press / release / hover / layout / window / dismiss / roll / gentle）
    bazi.ts          四柱、命盘、大运流年、万年历、跨盘关系、流日与时辰评分
    elements.ts      干支五行、藏干比例与合化五行
    xiyong.ts        日主旺衰、格局与喜用推算
    shensha.ts       逐柱神煞与白话释义
    i18n.ts          简繁转换
    solar.ts         真太阳时（经度 + 均时差 + 1986–1991 夏令时）
    cities.ts        城市经度表
    frost.ts         按窗口位置对齐壁纸磨砂图层
    settings.svelte.ts  设置存储 + 多窗口同步
    actions.ts       按压手感、弹簧高亮
  components/        Glyph（干支翻牌）、Cell、Segmented（果冻滑块）
  widget/            小卡片窗口：四柱卡 / 胶囊横条 / 极简日柱 / 首次录入
  detail/            详情窗口：合盘 / 万年历 / 命盘
  menu/              右键菜单、托盘菜单与关于页
src-tauri/
  src/lib.rs         托盘、插件、命令
  src/wallpaper.rs   多屏壁纸读取、缩略图缓存、布局与亮度采样
  src/glass.rs       Windows 原生实时玻璃与跨平台亮度接口
  src/desktop.rs     桌面层与窗口层级
tests/               命理规则、日期边界、分布和磨砂图层测试
```

## 交互速查

| 操作 | 效果 |
|---|---|
| 单击小卡片 | 打开 / 关闭详情 |
| 拖动小卡片 | 松手后靠近屏幕边缘会自动吸附 |
| Ctrl + 滚轮 | 阻尼缩放（0.8–1.6 倍），超出范围有橡皮筋回弹 |
| 右键小卡片 | 布局、主题、繁体、一行结论、冲合点亮、层级、开机自启、重新录入生辰 |
| 托盘图标 | 左键将卡片叫到前台，右键可隐藏或重置位置 |
| 详情窗 | Esc 或点外部关闭，万年历可以左右拖动或用滚轮翻月 |

## 隐私声明 / Privacy Policy

本应用为纯本地离线桌面软件：你录入的出生时间、城市与偏好设置仅保存在本机用户配置目录中，应用**不发起任何网络请求，不收集、上传或共享任何个人数据与遥测信息**。

This application runs completely offline on the user's local device. Birth time, city selection, and preferences are stored exclusively in local application storage. The software **does not transfer any data over the network and collects zero personal data, analytics, or telemetry**.

## 代码签名政策 / Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/) *(application in progress)*.

- **Build & Signing**: Official release binaries are built directly from this public repository via reproducible [GitHub Actions](.github/workflows/release.yml) workflows.
- **Team Roles**: Committers, reviewers, and release approvers are limited to the repository maintainer (`dybogc0117-creator` / diony).

## 开源协议 / License

本项目采用 [MIT License](LICENSE) 开源。
