//! 桌面壁纸采样。屏幕与壁纸矩形均用左上原点的物理像素，
//! 前端磨砂与自适应亮度共用同一份布局。

use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::Mutex;

#[derive(Hash)]
struct Mon {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    path: String,
    position: &'static str,
    bg: [u8; 3],
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

impl Mon {
    fn bounds(&self) -> Rect {
        Rect {
            x: self.x.into(),
            y: self.y.into(),
            w: self.w.into(),
            h: self.h.into(),
        }
    }
}

#[derive(Serialize, Clone)]
struct MonitorWall {
    screen: Rect,
    draw: Rect,
    repeat: bool,
    bg: [u8; 3],
    image: Option<String>,
    #[cfg(any(target_os = "macos", test))]
    #[serde(skip)]
    pixels: Option<std::sync::Arc<image::RgbImage>>,
}

#[derive(Serialize, Clone)]
pub struct WallpaperInfo {
    monitors: Vec<MonitorWall>,
    sig: String,
}

static CACHE: Mutex<Option<WallpaperInfo>> = Mutex::new(None);

fn signature(monitors: &[Mon]) -> String {
    let mut hash = DefaultHasher::new();
    monitors.hash(&mut hash);
    for mon in monitors {
        std::fs::metadata(&mon.path)
            .and_then(|m| m.modified())
            .ok()
            .hash(&mut hash);
    }
    format!("{:016x}", hash.finish())
}

#[tauri::command]
pub async fn wallpaper_sig(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || imp::query(&app).map(|m| signature(&m)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn wallpaper_info(app: tauri::AppHandle) -> Result<WallpaperInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let screens = imp::query(&app)?;
        let sig = signature(&screens);
        // 多个窗口可能同时请求同一张壁纸。先完成主线程查询，再串行更新缓存。
        let mut cache = CACHE.lock().map_err(|e| e.to_string())?;
        if let Some(c) = cache.as_ref().filter(|c| c.sig == sig) {
            return Ok(c.clone());
        }
        let mut done = HashMap::new();
        let monitors = screens
            .iter()
            .map(|m| {
                let enc = done
                    .entry(&m.path)
                    .or_insert_with(|| encode(&m.path))
                    .as_ref();
                let screen = m.bounds();
                let area = if m.position == "span" {
                    desktop(&screens, screen)
                } else {
                    screen
                };
                MonitorWall {
                    screen,
                    draw: enc.map_or(screen, |e| placement(area, m.position, e.size)),
                    repeat: m.position == "tile",
                    bg: m.bg,
                    image: enc.map(|e| e.url.clone()),
                    #[cfg(any(target_os = "macos", test))]
                    pixels: enc.map(|e| e.pixels.clone()),
                }
            })
            .collect();
        let info = WallpaperInfo { monitors, sig };
        *cache = Some(info.clone());
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn desktop(screens: &[Mon], initial: Rect) -> Rect {
    screens.iter().map(Mon::bounds).fold(initial, |a, b| {
        let x = a.x.min(b.x);
        let y = a.y.min(b.y);
        Rect {
            x,
            y,
            w: (a.x + a.w).max(b.x + b.w) - x,
            h: (a.y + a.h).max(b.y + b.h) - y,
        }
    })
}

fn placement(area: Rect, mode: &str, size: (u32, u32)) -> Rect {
    let (iw, ih) = (f64::from(size.0), f64::from(size.1));
    if iw <= 0. || ih <= 0. || mode == "stretch" {
        return area;
    }
    let scale = match mode {
        "center" | "tile" => 1.,
        "fit" => (area.w / iw).min(area.h / ih),
        _ => (area.w / iw).max(area.h / ih),
    };
    let (w, h) = (iw * scale, ih * scale);
    Rect {
        x: if mode == "tile" {
            area.x
        } else {
            area.x + (area.w - w) * 0.5
        },
        y: if mode == "tile" {
            area.y
        } else {
            area.y + (area.h - h) * 0.5
        },
        w,
        h,
    }
}

struct Encoded {
    url: String,
    size: (u32, u32),
    #[cfg(any(target_os = "macos", test))]
    pixels: std::sync::Arc<image::RgbImage>,
}

fn thumbnail(path: &str) -> Option<(image::RgbImage, (u32, u32))> {
    let img = image::ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .decode()
        .ok()?;
    Some((
        img.thumbnail(480, 480).to_rgb8(),
        (img.width(), img.height()),
    ))
}

fn encode(path: &str) -> Option<Encoded> {
    if path.is_empty() || !std::path::Path::new(path).is_file() {
        return None;
    }
    let thumb = thumbnail(path);
    #[cfg(target_os = "macos")]
    let thumb = thumb.or_else(|| imp::system_thumbnail(path));
    let (small, size) = thumb?;
    let blurred = image::imageops::blur(&small, 1.4);
    let mut buf = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 82)
        .encode_image(&blurred)
        .ok()?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(buf);
    Some(Encoded {
        url: format!("data:image/jpeg;base64,{b64}"),
        size,
        #[cfg(any(target_os = "macos", test))]
        pixels: std::sync::Arc::new(blurred),
    })
}

#[cfg(windows)]
mod imp {
    use super::Mon;
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        DesktopWallpaper, IDesktopWallpaper, DWPOS_CENTER, DWPOS_FIT, DWPOS_SPAN, DWPOS_STRETCH,
        DWPOS_TILE,
    };

    fn take(p: PWSTR) -> String {
        unsafe {
            let s = p.to_string().unwrap_or_default();
            CoTaskMemFree(Some(p.0 as *const _));
            s
        }
    }

    fn transcoded() -> String {
        std::env::var("APPDATA")
            .map(|a| format!("{a}\\Microsoft\\Windows\\Themes\\TranscodedWallpaper"))
            .unwrap_or_default()
    }

    pub(super) fn query(_: &tauri::AppHandle) -> Result<Vec<Mon>, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let dw: IDesktopWallpaper =
                CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let n = dw.GetMonitorDevicePathCount().map_err(|e| e.to_string())?;
            let position = match dw.GetPosition() {
                Ok(p) if p == DWPOS_CENTER => "center",
                Ok(p) if p == DWPOS_TILE => "tile",
                Ok(p) if p == DWPOS_STRETCH => "stretch",
                Ok(p) if p == DWPOS_FIT => "fit",
                Ok(p) if p == DWPOS_SPAN => "span",
                _ => "fill",
            };
            let c = dw.GetBackgroundColor().map(|c| c.0).unwrap_or(0);
            let bg = [c as u8, (c >> 8) as u8, (c >> 16) as u8];
            let mut monitors = Vec::new();
            for i in 0..n {
                let Ok(id) = dw.GetMonitorDevicePathAt(i) else {
                    continue;
                };
                let idc = PCWSTR(id.0);
                if let Ok(r) = dw.GetMonitorRECT(idc) {
                    if r.right > r.left && r.bottom > r.top {
                        let mut path = dw.GetWallpaper(idc).map(take).unwrap_or_default();
                        if path.is_empty() || !std::path::Path::new(&path).exists() {
                            path = transcoded();
                        }
                        monitors.push(Mon {
                            x: r.left,
                            y: r.top,
                            w: r.right - r.left,
                            h: r.bottom - r.top,
                            path,
                            position,
                            bg,
                        });
                    }
                }
                take(id);
            }
            Ok(monitors)
        }
    }
}

#[cfg(any(target_os = "macos", test))]
fn screen_rect(primary_h: f64, frame: Rect, scale: f64) -> (i32, i32, i32, i32) {
    let physical = |n: f64| (n * scale).round() as i32;
    (
        physical(frame.x),
        physical(primary_h - frame.y - frame.h),
        physical(frame.w),
        physical(frame.h),
    )
}

#[cfg(any(target_os = "macos", test))]
fn image_mode(scaling: isize, clip: bool, tiled: bool) -> &'static str {
    // NSImageScaling：独立缩放 1、不缩放 2，等比缩放按是否允许裁剪区分。
    match scaling {
        _ if tiled => "tile",
        1 => "stretch",
        2 => "center",
        _ if clip => "fill",
        _ => "fit",
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{image_mode, screen_rect, Mon, Rect};
    use objc2::{runtime::AnyObject, MainThreadMarker};
    use objc2_app_kit::{
        NSColor, NSColorSpace, NSScreen, NSWorkspace, NSWorkspaceDesktopImageAllowClippingKey,
        NSWorkspaceDesktopImageFillColorKey, NSWorkspaceDesktopImageScalingKey,
    };
    use objc2_foundation::{NSDictionary, NSNumber, NSString};
    use std::process::Command;

    fn options(dict: &NSDictionary<NSString, AnyObject>) -> (&'static str, [u8; 3]) {
        // SAFETY: AppKit 在进程整个生命周期内持有这三个常量字符串。
        let (scale, clip, fill) = unsafe {
            (
                NSWorkspaceDesktopImageScalingKey,
                NSWorkspaceDesktopImageAllowClippingKey,
                NSWorkspaceDesktopImageFillColorKey,
            )
        };
        let number = |key: &NSString| dict.objectForKey(key)?.downcast::<NSNumber>().ok();
        let scaling = number(scale).map_or(3, |n| n.integerValue());
        let clip = number(clip).is_some_and(|n| n.boolValue());
        // AppKit 没有公开的 tile 枚举。仅在选项明确给出平铺标记时使用。
        let tiled = dict.keys().any(|key| {
            let name = key.to_string().to_ascii_lowercase();
            if name.contains("tile") || name.contains("tiling") {
                return number(&key).is_some_and(|n| n.boolValue());
            }
            name.contains("placement")
                && dict
                    .objectForKey(&key)
                    .and_then(|v| v.downcast::<NSString>().ok())
                    .is_some_and(|v| {
                        matches!(
                            v.to_string().to_ascii_lowercase().as_str(),
                            "tile" | "tiled"
                        )
                    })
        });
        let bg = dict
            .objectForKey(fill)
            .and_then(|v| v.downcast::<NSColor>().ok())
            .and_then(|c| c.colorUsingColorSpace(&NSColorSpace::sRGBColorSpace()))
            .map(|c| {
                [c.redComponent(), c.greenComponent(), c.blueComponent()]
                    .map(|v| (v.clamp(0., 1.) * 255.).round() as u8)
            })
            .unwrap_or([0; 3]);
        (image_mode(scaling, clip, tiled), bg)
    }

    fn read_screens() -> Result<Vec<Mon>, String> {
        let mtm = MainThreadMarker::new().ok_or("NSScreen requires the main thread")?;
        let screens = NSScreen::screens(mtm);
        let Some(primary) = screens.firstObject() else {
            return Ok(Vec::new());
        };
        let primary_h = primary.frame().size.height;
        let workspace = NSWorkspace::sharedWorkspace();
        let mut monitors = Vec::new();
        for screen in screens.iter() {
            let f = screen.frame();
            let frame = Rect {
                x: f.origin.x,
                y: f.origin.y,
                w: f.size.width,
                h: f.size.height,
            };
            let (x, y, w, h) = screen_rect(primary_h, frame, screen.backingScaleFactor());
            if w <= 0 || h <= 0 {
                continue;
            }
            let path = workspace
                .desktopImageURLForScreen(&screen)
                .filter(|url| url.isFileURL())
                .and_then(|url| url.path())
                .map(|s| s.to_string())
                .unwrap_or_default();
            let (position, bg) = workspace
                .desktopImageOptionsForScreen(&screen)
                .map(|d| options(&d))
                .unwrap_or(("fill", [0; 3]));
            monitors.push(Mon {
                x,
                y,
                w,
                h,
                path,
                position,
                bg,
            });
        }
        Ok(monitors)
    }

    pub(super) fn query(app: &tauri::AppHandle) -> Result<Vec<Mon>, String> {
        // AppKit 只在主线程查询，文件 I/O 和模糊编码留在阻塞线程。
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(read_screens());
        })
        .map_err(|e| e.to_string())?;
        rx.recv().map_err(|e| e.to_string())?
    }

    /// 由系统 ImageIO 处理 HEIC（含动态壁纸的静态帧）和 TIFF。
    /// 保留原始像素尺寸供居中、平铺计算，临时缩略图随目录自动清理。
    pub(super) fn system_thumbnail(path: &str) -> Option<(image::RgbImage, (u32, u32))> {
        let dir = tempfile::tempdir().ok()?;
        let out = dir.path().join("thumb.png");
        let result = Command::new("/usr/bin/sips")
            .env("LC_ALL", "C")
            .args([
                "-g",
                "pixelWidth",
                "-g",
                "pixelHeight",
                "-Z",
                "480",
                "-s",
                "format",
                "png",
                path,
                "--out",
            ])
            .arg(&out)
            .output()
            .ok()?;
        if !result.status.success() {
            return None;
        }
        let pixels = image::open(out).ok()?.to_rgb8();
        let log = String::from_utf8_lossy(&result.stdout);
        let dimension = |key: &str| {
            log.lines()
                .find_map(|line| line.trim().strip_prefix(key)?.trim().parse::<u32>().ok())
                .filter(|v| *v > 0)
        };
        let w = dimension("pixelWidth:").unwrap_or_else(|| pixels.width());
        let h = dimension("pixelHeight:").unwrap_or_else(|| pixels.height());
        Some((pixels, (w, h)))
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod imp {
    pub(super) fn query(_: &tauri::AppHandle) -> Result<Vec<super::Mon>, String> {
        Err("unsupported".into())
    }
}

#[cfg(target_os = "macos")]
pub fn cached_luma(x: i32, y: i32, w: i32, h: i32) -> Option<f32> {
    let guard = CACHE.try_lock().ok()?;
    region_luma(&guard.as_ref()?.monitors, x, y, w, h)
}

#[cfg(any(target_os = "macos", test))]
fn region_luma(monitors: &[MonitorWall], x: i32, y: i32, w: i32, h: i32) -> Option<f32> {
    if w <= 0 || h <= 0 {
        return None;
    }
    let mut sum = 0.;
    let mut count = 0;
    // 固定采样开销，不抓屏。跨屏时逐点寻找显示器，信箱边与无图处使用填充色。
    for j in 0..12 {
        for i in 0..12 {
            let px = x as f64 + (i as f64 + 0.5) * w as f64 / 12.;
            let py = y as f64 + (j as f64 + 0.5) * h as f64 / 12.;
            let Some(m) = monitors.iter().find(|m| {
                let a = m.screen;
                px >= a.x && py >= a.y && px < a.x + a.w && py < a.y + a.h
            }) else {
                continue;
            };
            let [r, g, b] = m
                .pixels
                .as_ref()
                .and_then(|img| {
                    let mut u = (px - m.draw.x) / m.draw.w;
                    let mut v = (py - m.draw.y) / m.draw.h;
                    if m.repeat {
                        u = u.rem_euclid(1.);
                        v = v.rem_euclid(1.);
                    }
                    if !(0.0..1.0).contains(&u) || !(0.0..1.0).contains(&v) {
                        return None;
                    }
                    img.get_pixel_checked(
                        (u * img.width() as f64) as u32,
                        (v * img.height() as f64) as u32,
                    )
                    .map(|p| p.0)
                })
                .unwrap_or(m.bg);
            sum += 0.2126 * r as f32 + 0.7152 * g as f32 + 0.0722 * b as f32;
            count += 1;
        }
    }
    (count > 0).then(|| (sum / (255. * count as f32)).clamp(0., 1.))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rect(x: i32, y: i32, w: i32, h: i32) -> Rect {
        Rect {
            x: x.into(),
            y: y.into(),
            w: w.into(),
            h: h.into(),
        }
    }

    #[test]
    fn appkit_retina_and_adjacent_screens() {
        let convert = |f, scale| screen_rect(900., f, scale);
        assert_eq!(convert(rect(0, 0, 1440, 900), 2.), (0, 0, 2880, 1800));
        assert_eq!(
            convert(rect(-1280, -124, 1280, 1024), 1.),
            (-1280, 0, 1280, 1024)
        );
        assert_eq!(
            convert(rect(1440, 0, 800, 600), 2.),
            (2880, 600, 1600, 1200)
        );
        assert_eq!(convert(rect(0, 900, 1280, 800), 1.), (0, -800, 1280, 800));
        assert_eq!(convert(rect(0, -800, 1280, 800), 2.), (0, 1800, 2560, 1600));
    }

    #[test]
    fn appkit_modes_and_image_rectangles() {
        let area = rect(-200, 0, 200, 100);
        for (scale, clip, tile, mode, expected) in [
            (3, true, false, "fill", rect(-200, -50, 200, 200)),
            (3, false, false, "fit", rect(-150, 0, 100, 100)),
            (1, true, false, "stretch", area),
            (2, false, false, "center", rect(-120, 30, 40, 40)),
            (2, false, true, "tile", rect(-200, 0, 40, 40)),
        ] {
            assert_eq!(image_mode(scale, clip, tile), mode);
            assert_eq!(placement(area, mode, (40, 40)), expected);
        }
    }

    #[test]
    fn samples_image_crop_letterbox_and_tile() {
        let mut pixels = image::RgbImage::new(2, 1);
        pixels.put_pixel(1, 0, image::Rgb([255; 3]));
        let screen = rect(-100, 0, 100, 100);
        let mut wall = MonitorWall {
            screen,
            draw: placement(screen, "fit", (2, 1)),
            repeat: false,
            bg: [255, 0, 0],
            image: None,
            pixels: Some(pixels.into()),
        };
        let at = |m: &MonitorWall, x, y| region_luma(std::slice::from_ref(m), x, y, 8, 8).unwrap();
        assert!((at(&wall, -60, 10) - 0.2126).abs() < 0.001);
        assert_eq!(at(&wall, -90, 40), 0.);
        assert_eq!(at(&wall, -20, 40), 1.);
        wall.draw = placement(screen, "fill", (2, 1));
        assert_eq!(at(&wall, -90, 10), 0.);
        wall.draw = placement(screen, "tile", (20, 10));
        wall.repeat = true;
        assert_eq!(at(&wall, -80, 10), 0.);
        assert_eq!(at(&wall, -70, 10), 1.);
    }

    #[test]
    fn solid_color_multiple_screens_and_empty_regions() {
        let solid = |x, gray| MonitorWall {
            screen: rect(x, 0, 100, 100),
            draw: rect(x, 0, 100, 100),
            repeat: false,
            bg: [gray; 3],
            image: None,
            pixels: None,
        };
        let monitors = [solid(-100, 0), solid(0, 255)];
        assert_eq!(region_luma(&monitors, -50, 10, 100, 20), Some(0.5));
        assert_eq!(region_luma(&monitors, 0, 0, 0, 30), None);
        assert_eq!(region_luma(&monitors, 0, 200, 30, 30), None);
        assert!(encode("").is_none());
    }

    #[test]
    fn signature_tracks_screen_settings_and_path() {
        let mut m = Mon {
            x: 0,
            y: 0,
            w: 100,
            h: 50,
            path: String::new(),
            bg: [0; 3],
            position: "fit",
        };
        let sig = |m: &Mon| signature(std::slice::from_ref(m));
        let mut ids = std::collections::HashSet::from([sig(&m)]);
        m.bg = [120; 3];
        ids.insert(sig(&m));
        m.position = "fill";
        ids.insert(sig(&m));
        m.x = -100;
        ids.insert(sig(&m));
        m.path = "icons/32x32.png".into();
        ids.insert(sig(&m));
        assert_eq!(ids.len(), 5);
        let icon = encode(&m.path).unwrap();
        assert_eq!(icon.size, (32, 32));
        assert!(icon.url.starts_with("data:image/jpeg;base64,"));
    }
}
