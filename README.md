<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="80" height="80" alt="甲 · 八字小组件" />
  <h1>甲 · 八字小组件</h1>
  <p><strong>一块安静落在桌面上的极简实时毛玻璃八字小摆件</strong></p>
  <p>实时显示当前时刻的年、月、日、时四柱，与你的本命盘对照合冲、喜用与万年历。纯本地离线运行，零联网零追踪。</p>

  <p>
    <a href="https://github.com/dybogc0117-creator/jia-bazi-widget/releases/latest">
      <img src="https://img.shields.io/github/v/release/dybogc0117-creator/jia-bazi-widget?color=187a40&label=Release&style=flat-square" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-1f60ba?style=flat-square" alt="Platform" />
    <img src="https://img.shields.io/badge/Stack-Tauri%202%20%C2%B7%20Svelte%205%20%C2%B7%20Rust-8a5b20?style=flat-square" alt="Stack" />
    <a href="LICENSE">
      <img src="https://img.shields.io/github/license/dybogc0117-creator/jia-bazi-widget?color=b37c0a&style=flat-square" alt="MIT License" />
    </a>
  </p>

  <p>
    <a href="https://github.com/dybogc0117-creator/jia-bazi-widget/releases/latest"><strong>⬇️ 下载最新版安装包（Windows / macOS）</strong></a>
    &nbsp;·&nbsp;
    <a href="#功能亮点">功能亮点</a>
    &nbsp;·&nbsp;
    <a href="#交互速查">交互速查</a>
    &nbsp;·&nbsp;
    <a href="#开发与构建">开发构建</a>
  </p>
</div>

<br />

## 实机预览

> 双端均采用系统原生实时毛玻璃合成（**Windows**：`Windows.UI.Composition` `HostBackdropBrush` + Direct2D 高斯模糊；**macOS**：原生 `CABackdropLayer` + CoreAnimation 硬件圆角阴影），桌面壁纸与其他应用窗口实时透出并柔和模糊。

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview/light-wallpaper.png" alt="浅色模式 · 渐变壁纸" />
      <br /><sub>浅色磨砂 · 主卡与详情合盘</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview/dark-wallpaper.png" alt="深色模式 · 渐变壁纸" />
      <br /><sub>深色磨砂 · 夜间柔光五行字</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/preview/light-over-app.png" alt="浅色模式 · 悬浮于应用窗口之上" />
      <br /><sub>浅色磨砂 · 压在应用窗口之上（实时透出背后内容）</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/preview/dark-over-app.png" alt="深色模式 · 悬浮于应用窗口之上" />
      <br /><sub>深色磨砂 · 压在应用窗口之上（实时透出背后内容）</sub>
    </td>
  </tr>
</table>

---

## 功能亮点

- **克制的八字桌面美学**：默认仅留干支八字，五行分色、宋体排布；支持 **四柱卡 / 胶囊横条 / 极简日柱** 三种桌面形态，以及 **简 / 繁体** 一键切换。
- **双端原生实时毛玻璃**：
  - **Windows**：`HostBackdropBrush` + Direct2D 高斯模糊 + 桌面层锚定（`Win+D` / 显示桌面不隐藏）。
  - **macOS**：原生 `CABackdropLayer` 实时模糊 + `CoreAnimation` 硬件圆角阴影，零录屏权限需求。
- **细腻的物理弹簧手感**：自研弹簧物理引擎驱动悬停抬升、按压回弹、边缘磁吸、`Ctrl + 滚轮` 阻尼缩放（含橡皮筋越界回弹）与干支整点翻牌动效。
- **日主旺衰与个性化喜用神**：支持真太阳时（经度 + 均时差 + 1986–1991 夏令时）与 23 点换日；按得令 / 得地 / 得势自动评估旺衰与喜用五行，也支持在「命盘」中手动微调喜用。
- **流日合盘 · 万年历 · 逐柱神煞**：单击主卡展开详情，查看当日流日与本命的 **合 / 冲 / 刑 / 害 / 三合 / 半合**（悬停联动高亮）、十二时辰吉平静、月历翻阅与白话神煞释义。
- **深浅模式随心切换**：支持浅色、深色、22:00 昼夜自动切换，以及跟随背景明暗自适应。
- **极致轻量 · 纯本地离线**：基于 Tauri 2 + Rust 构建，安装包仅 ~1.7 MB（Windows）/ ~4.9 MB（macOS 通用版），不联网、不收集任何隐私数据。

---

## 下载安装包

前往 [GitHub Releases 最新版本](https://github.com/dybogc0117-creator/jia-bazi-widget/releases/latest) 的 **Assets** 下载：

| 平台 | 文件名 | 安装方式 |
|---|---|---|
| **Windows x64** | `Jia-Bazi-Widget_*_x64-setup.exe` | 运行简体中文安装向导（支持原地覆盖升级，自动保留生辰与配置） |
| **macOS 通用版（Apple Silicon & Intel）** | `Jia-Bazi-Widget_*_universal.dmg` | 打开 DMG 后将「八字小组件」拖入「应用程序」即可 |

> **首次下载 / 安装安全提示放行说明**（个人免费开源软件，暂未购买商业代码签名证书）：
> - **Windows 浏览器拦截**：Edge 点下载提示 `...` → **保留** → **显示更多** → **仍然保留**；Chrome 在下载栏或 `Ctrl+J` 点 **保留危险文件**。
> - **Windows 蓝色弹窗（SmartScreen）**：点击 **「更多信息」** → **「仍要运行」**。
> - **macOS（无法验证开发者）**：打开 **「系统设置 → 隐私与安全性」**，在底部找到提示并点击 **「仍要打开」**。

---

## 交互速查

| 操作 | 效果 |
|---|---|
| **单击小卡片** | 打开 / 收起详情面板（合盘 / 万年历 / 命盘） |
| **拖动小卡片** | 自由摆放，松手靠近屏幕边缘自动磁吸 |
| **`Ctrl + 滚轮`** | 阻尼缩放（0.8×–1.6×），超出范围橡皮筋回弹 |
| **右键小卡片** | 切换布局缩略图、主题、简繁、一行结论、冲合点亮、窗口层级、开机自启、重录生辰 |
| **托盘 / 菜单栏「甲」图标** | 左键将卡片召回前台，右键呼出快捷菜单与关于页 |
| **详情面板** | `Esc` 或点击外部关闭；万年历支持左右拖动或滚轮翻月；悬停合冲标签高亮对应干支 |

---

## 排盘与「吉 / 平 / 静」推算说明

本应用使用 [lunar-javascript](https://github.com/6tail/lunar-javascript) 计算历法与四柱，每日 **23:00 换日**，小卡片、合盘、万年历与右键菜单缩略图共享同一套推算引擎：

- **旺衰与喜用**：原局得令占 40 分、得地占 30 分、得势占 30 分，合局修正不超过 ±6 分（总分 0–100）；藏干按本气 / 中气 / 余气 `6∶3∶1` 分配，结合从格条件与冬夏调候取用。可在「命盘」中悬停日主标签查看分值说明，或点击手动指定一至两种喜用五行。
- **流日与时辰评分**：以当日干支五行喜忌为主（天干 45%、地支 55%），叠加与本命盘的合 / 冲（及可选的刑 / 害 / 三合 / 半合）关系修正；温和呈现为「吉 / 平 / 静」三档。

> 以上内容为传统文化与历法算法参考，仅供日常趣味查阅。

---

## 开发与构建

开发环境建议 **Node.js 22+** 与稳定版 **Rust**（Windows 需 VS Build Tools C++ 工作负载，macOS 需 Xcode Command Line Tools）：

```bash
npm ci
npm run tauri dev
```

Windows 安装依赖后也可直接双击根目录的 `启动开发版.bat`。

### 测试与打包

```bash
npm test
npx svelte-check --tsconfig ./tsconfig.json --threshold error
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run tauri build -- --no-bundle
```

推送与应用版本一致的 `v*` 标签后，[GitHub Actions 发布工作流](.github/workflows/release.yml) 会自动编译并上传 Windows x64 安装包与 macOS Universal（Apple Silicon + Intel）磁盘映像。

<details>
<summary><strong>点击展开项目目录结构</strong></summary>

```text
src/
  lib/
    spring.ts           物理弹簧引擎与动效令牌（press / release / hover / layout / window / dismiss / roll / gentle）
    bazi.ts             四柱、命盘、大运流年、万年历、跨盘关系、流日与时辰评分
    elements.ts         干支五行、藏干比例与合化五行
    xiyong.ts           日主旺衰、格局与喜用推算
    shensha.ts          逐柱神煞与白话释义
    i18n.ts             简繁转换
    solar.ts            真太阳时（经度 + 均时差 + 1986–1991 夏令时）
    cities.ts           城市经度表
    glass.ts            原生实时毛玻璃桥接（Windows / macOS）
    frost.ts            壁纸磨砂兜底图层
    settings.svelte.ts  设置存储与多窗口同步
    actions.ts          按压手感与弹簧高亮
  components/           Glyph（干支翻牌）、Cell、Segmented（果冻滑块）
  widget/               主卡窗口：四柱卡 / 胶囊横条 / 极简日柱 / 首次录入
  detail/               详情窗口：合盘 / 万年历 / 命盘
  menu/                 右键菜单、托盘菜单与关于页
src-tauri/
  src/lib.rs            托盘、插件与 IPC 命令
  src/glass.rs          Windows HostBackdropBrush + macOS CABackdropLayer & CoreAnimation 原生阴影
  src/wallpaper.rs      多屏壁纸读取与亮度采样
  src/desktop.rs        桌面层锚定与窗口层级
tests/                  命理规则、日期边界、分布与磨砂图层单元测试
```

</details>

---

## 隐私声明 / Privacy Policy

本应用为纯本地离线桌面软件：你录入的出生时间、城市与偏好设置仅保存在本机用户配置目录中，应用**不发起任何网络请求，不收集、上传或共享任何个人数据与遥测信息**。

This application runs completely offline on the user's local device. Birth time, city selection, and preferences are stored exclusively in local application storage. The software **does not transfer any data over the network and collects zero personal data, analytics, or telemetry**.

## 构建透明与开源协议

- **可复现构建**：所有正式版安装包均由本公开仓库通过 [GitHub Actions](.github/workflows/release.yml) 直接编译发布，由仓库维护者 **diony（小狄）**（`@dybogc0117-creator`）独立维护。
- **开源协议**：本项目采用 [MIT License](LICENSE) 开源。如果喜欢这块桌面小摆件，欢迎点一颗 ⭐ **Star** 支持！
