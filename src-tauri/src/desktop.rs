//! Windows 原生桌面摆件层级守护：
//! 1. 赋予小组件 `WS_EX_TOOLWINDOW`（移除 `WS_EX_APPWINDOW` 与最小化/最大化框），
//!    避免被任务栏、Alt+Tab、`Win+M`、`Win+D`（显示桌面）误伤或最小化。
//! 2. 设置 `DWMWA_EXCLUDED_FROM_PEEK` / `DWMWA_DISALLOW_PEEK`，
//!    防止鼠标悬停右下角触发「预览桌面 / Aero Peek」时小组件透明消失。
//! 3. 处于「桌面层 (`desktop`)」时，将小组件的 Owner (`GWLP_HWNDPARENT`) 绑定到当前承载
//!    `SHELLDLL_DefView` 的桌面宿主窗口（`Progman` 或 `WorkerW`）。
//!    在 Win32 中，被拥有窗口严格保持在 Owner 之上——因此即便按下 `Win+D` 抬升桌面、
//!    点击空白桌面或打开托盘溢出面板，小组件都绝对不会沉到壁纸后面消失，
//!    同时依然保持顶级窗口身份，实时毛玻璃 (`HostBackdropBrush`) 完整可用。

#[cfg(windows)]
mod imp {
    use windows::core::{w, BOOL};
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_DISALLOW_PEEK, DWMWA_EXCLUDED_FROM_PEEK,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetWindowLongPtrW, SetWindowLongPtrW,
        SetWindowPos, GWL_EXSTYLE, GWL_STYLE, GWLP_HWNDPARENT, HWND_BOTTOM, HWND_NOTOPMOST,
        HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        WS_EX_APPWINDOW, WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX, WS_MINIMIZEBOX,
    };

    /// 查找当前承载桌面图标 (`SHELLDLL_DefView`) 的顶级桌面宿主窗口（`Progman` 或 `WorkerW`）
    fn find_desktop_host() -> Option<HWND> {
        unsafe {
            if let Ok(progman) = FindWindowW(w!("Progman"), None) {
                if !progman.0.is_null() {
                    if let Ok(def) = FindWindowExW(Some(progman), None, w!("SHELLDLL_DefView"), None)
                    {
                        if !def.0.is_null() {
                            return Some(progman);
                        }
                    }
                }
            }

            let mut found: HWND = HWND(std::ptr::null_mut());
            unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
                if let Ok(def) = FindWindowExW(Some(hwnd), None, w!("SHELLDLL_DefView"), None) {
                    if !def.0.is_null() {
                        *(lparam.0 as *mut HWND) = hwnd;
                        return BOOL(0);
                    }
                }
                BOOL(1)
            }
            let _ = EnumWindows(Some(enum_cb), LPARAM(&mut found as *mut HWND as isize));
            if !found.0.is_null() {
                return Some(found);
            }

            FindWindowW(w!("Progman"), None)
                .ok()
                .filter(|h| !h.0.is_null())
        }
    }

    /// 配置桌面摆件专用窗口样式：ToolWindow + 禁止最小化 + 豁免 Aero Peek
    pub fn configure_tool_window(hwnd_raw: isize, lock_minmax: bool) {
        let hwnd = HWND(hwnd_raw as *mut _);
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let new_ex = (ex | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize);
            if new_ex != ex {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
            }
            if lock_minmax {
                let st = GetWindowLongPtrW(hwnd, GWL_STYLE);
                let new_st = st & !((WS_MINIMIZEBOX.0 | WS_MAXIMIZEBOX.0) as isize);
                if new_st != st {
                    SetWindowLongPtrW(hwnd, GWL_STYLE, new_st);
                }
            }
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
            let on: i32 = 1;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_EXCLUDED_FROM_PEEK,
                &on as *const i32 as *const _,
                4,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_DISALLOW_PEEK,
                &on as *const i32 as *const _,
                4,
            );
        }
    }

    /// 将小组件绑定/解绑桌面 Owner，并设置精准 Z 序
    pub fn apply_owner_and_z(hwnd_raw: isize, mode: &str) {
        let hwnd = HWND(hwnd_raw as *mut _);
        unsafe {
            match mode {
                "desktop" => {
                    if let Some(host) = find_desktop_host() {
                        if host != hwnd {
                            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, host.0 as isize);
                        }
                    }
                    let _ = SetWindowPos(
                        hwnd,
                        Some(HWND_BOTTOM),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
                "top" => {
                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
                    let _ = SetWindowPos(
                        hwnd,
                        Some(HWND_TOPMOST),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
                _ => {
                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
                    let _ = SetWindowPos(
                        hwnd,
                        Some(HWND_NOTOPMOST),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
        }
    }
}

pub fn init_window(window: &tauri::WebviewWindow, lock_minmax: bool) {
    #[cfg(windows)]
    {
        let w = window.clone();
        let _ = window.run_on_main_thread(move || {
            if let Ok(h) = w.hwnd() {
                imp::configure_tool_window(h.0 as isize, lock_minmax);
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (window, lock_minmax);
}

pub fn set_level(window: &tauri::WebviewWindow, level: &str) {
    match level {
        "desktop" => {
            let _ = window.set_always_on_top(false);
            let _ = window.set_always_on_bottom(true);
            #[cfg(windows)]
            {
                let w = window.clone();
                let _ = window.run_on_main_thread(move || {
                    if let Ok(h) = w.hwnd() {
                        imp::configure_tool_window(h.0 as isize, true);
                        imp::apply_owner_and_z(h.0 as isize, "desktop");
                    }
                });
            }
        }
        "top" => {
            let _ = window.set_always_on_bottom(false);
            #[cfg(windows)]
            {
                let w = window.clone();
                let _ = window.run_on_main_thread(move || {
                    if let Ok(h) = w.hwnd() {
                        imp::apply_owner_and_z(h.0 as isize, "top");
                    }
                });
            }
            let _ = window.set_always_on_top(true);
        }
        _ => {
            let _ = window.set_always_on_bottom(false);
            let _ = window.set_always_on_top(false);
            #[cfg(windows)]
            {
                let w = window.clone();
                let _ = window.run_on_main_thread(move || {
                    if let Ok(h) = w.hwnd() {
                        imp::apply_owner_and_z(h.0 as isize, "normal");
                    }
                });
            }
        }
    }
}

#[tauri::command]
pub fn widget_set_level(window: tauri::WebviewWindow, level: String) {
    set_level(&window, &level);
}
