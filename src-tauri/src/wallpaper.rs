//! 桌面壁纸采样：读出每个显示器的壁纸，缩小 + 轻度模糊后以 data URL 交给前端，
//! 前端据此做"壁纸磨砂"（见 src/lib/frost.ts）。

use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Serialize, Clone)]
pub struct MonitorWall {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    image: Option<String>,
    img_w: u32,
    img_h: u32,
}

#[derive(Serialize, Clone)]
pub struct WallpaperInfo {
    position: String,
    bg: String,
    monitors: Vec<MonitorWall>,
    sig: String,
}

static CACHE: Mutex<Option<WallpaperInfo>> = Mutex::new(None);

#[tauri::command]
pub async fn wallpaper_sig() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| imp::query().map(|q| q.sig))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn wallpaper_info() -> Result<WallpaperInfo, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let q = imp::query()?;
        if let Some(c) = CACHE.lock().unwrap().as_ref() {
            if c.sig == q.sig {
                return Ok(c.clone());
            }
        }
        let mut done: HashMap<String, Option<(String, u32, u32)>> = HashMap::new();
        let monitors = q
            .monitors
            .iter()
            .map(|m| {
                let enc = done
                    .entry(m.path.clone())
                    .or_insert_with(|| encode(&m.path))
                    .clone();
                MonitorWall {
                    x: m.x,
                    y: m.y,
                    w: m.w,
                    h: m.h,
                    img_w: enc.as_ref().map(|e| e.1).unwrap_or(0),
                    img_h: enc.as_ref().map(|e| e.2).unwrap_or(0),
                    image: enc.map(|e| e.0),
                }
            })
            .collect();
        let info = WallpaperInfo {
            position: q.position,
            bg: q.bg,
            monitors,
            sig: q.sig,
        };
        *CACHE.lock().unwrap() = Some(info.clone());
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 解码壁纸 → 缩到 480px 以内 → 轻度高斯模糊 → JPEG data URL
fn encode(path: &str) -> Option<(String, u32, u32)> {
    if path.is_empty() {
        return None;
    }
    let img = image::ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .decode()
        .ok()?;
    let (w, h) = (img.width(), img.height());
    let small = img.thumbnail(480, 480).to_rgb8();
    let blurred = image::imageops::blur(&small, 1.4);
    let mut buf = std::io::Cursor::new(Vec::new());
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 82);
    image::DynamicImage::ImageRgb8(blurred).write_with_encoder(enc).ok()?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(buf.into_inner());
    Some((format!("data:image/jpeg;base64,{b64}"), w, h))
}

pub struct Mon {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub path: String,
}
pub struct Query {
    pub monitors: Vec<Mon>,
    pub position: String,
    pub bg: String,
    pub sig: String,
}

#[cfg(windows)]
mod imp {
    use super::{Mon, Query};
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

    fn stamp(path: &str) -> String {
        std::fs::metadata(path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs().to_string())
            .unwrap_or_default()
    }

    pub fn query() -> Result<Query, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let dw: IDesktopWallpaper =
                CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let n = dw.GetMonitorDevicePathCount().map_err(|e| e.to_string())?;
            let mut monitors = Vec::new();
            for i in 0..n {
                let Ok(id) = dw.GetMonitorDevicePathAt(i) else { continue };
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
                        });
                    }
                }
                take(id);
            }
            let position = match dw.GetPosition() {
                Ok(p) if p == DWPOS_CENTER => "center",
                Ok(p) if p == DWPOS_TILE => "tile",
                Ok(p) if p == DWPOS_STRETCH => "stretch",
                Ok(p) if p == DWPOS_FIT => "fit",
                Ok(p) if p == DWPOS_SPAN => "span",
                _ => "fill",
            }
            .to_string();
            let c = dw.GetBackgroundColor().map(|c| c.0).unwrap_or(0);
            let bg = format!("rgb({},{},{})", c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff);
            let sig = monitors
                .iter()
                .map(|m| format!("{},{},{},{}|{}|{}", m.x, m.y, m.w, m.h, m.path, stamp(&m.path)))
                .collect::<Vec<_>>()
                .join(";")
                + &format!("#{position}#{bg}");
            Ok(Query { monitors, position, bg, sig })
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::Query;
    pub fn query() -> Result<Query, String> {
        // TODO: macOS 通过 NSWorkspace.desktopImageURL 读取壁纸；暂时回退为不透明玻璃
        Err("unsupported".into())
    }
}
