# 甲 · 八字小组件

一个放在桌面上的极简八字小卡片：只显示当前时刻的八个字（年、月、日、时四柱），点开后可看合盘、万年历与个人命盘。

- **作者**：Designed & Created by **diony（小狄）**
- **技术栈**：Tauri 2 + Svelte 5 + TypeScript + Windows Composition 原生实时毛玻璃
- **排盘引擎**：[lunar-javascript](https://github.com/6tail/lunar-javascript)

## 下载安装包

前往本仓库的 **Releases** 页面下载对应平台安装包：
- **Windows (x64)**：`*_x64-setup.exe`
- **macOS (Apple Silicon / M 系列)**：`*_aarch64.dmg`
- **macOS (Intel)**：`*_x64.dmg`

推送 `v*` 标签（如 `v0.1.0`）会自动触发 GitHub Actions 双端打包并发布到 Releases。

## 开发

调试阶段不打安装包，直接运行开发版：双击项目根目录的 **`启动开发版.bat`**，或者执行：

```bash
npm install
npm run tauri dev      # 开发模式（改代码自动刷新）
```

全部调试完毕后再统一打包：`npm run tauri build`（产物在 `src-tauri/target/release/bundle/nsis`）。

需要先安装 Node、Rust，以及 VS Build Tools 的 C++ 工作负载（仅 Windows）。

## 目录

```
src/
  lib/
    spring.ts        物理弹簧引擎 + 动效令牌（press / release / hover / layout / window / dismiss / roll / gentle）
    bazi.ts          排盘封装：当前四柱、命盘、大运流年、万年历、合冲关系、吉/平/静（示意算法）
    shensha.ts       逐柱神煞
    solar.ts         真太阳时（经度 + 均时差 + 1986–1991 夏令时）
    cities.ts        城市经度表
    frost.ts         壁纸磨砂：按窗口位置对齐桌面壁纸
    settings.svelte.ts  设置存储 + 多窗口同步
    actions.ts       按压手感、弹簧高亮
  components/        Glyph（干支翻牌）、Cell、Segmented（果冻滑块）
  widget/            小卡片窗口：四柱卡 / 胶囊横条 / 极简日柱 / 首次录入
  detail/            详情窗口：合盘 / 万年历 / 命盘
src-tauri/
  src/lib.rs         托盘、插件、命令
  src/wallpaper.rs   读取桌面壁纸（Windows IDesktopWallpaper）
```

## 交互速查

| 操作 | 效果 |
|---|---|
| 单击小卡片 | 打开 / 关闭详情 |
| 拖动小卡片 | 拎起移动；松手后靠近屏幕边缘会自动吸附 |
| Ctrl + 滚轮 | 阻尼缩放（0.8–1.6 倍），超出范围有橡皮筋回弹 |
| 右键小卡片 | 布局、主题、繁体、一行结论、冲合点亮、层级、开机自启、重新录入生辰 |
| 托盘图标 | 左键显示 / 隐藏，右键菜单 |
| 详情窗 | Esc 或点外部关闭；万年历可以左右拖动或用滚轮翻月 |

## 待办

- 吉 / 平 / 静 换成按日主旺衰、喜用神判断的正式算法
- macOS 读取壁纸做磨砂（目前回退为不透明玻璃）
- 合盘加入刑、害、三合、半合（可选）
- 童子等复杂神煞
