mod desktop;
mod glass;
mod wallpaper;

use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn widget_summon(app: tauri::AppHandle) {
    summon_widget(&app);
}

#[tauri::command]
fn widget_hide(app: tauri::AppHandle) {
    hide_widget(&app);
}

#[tauri::command]
fn widget_reset_pos(app: tauri::AppHandle) {
    summon_widget(&app);
    let _ = app.emit("widget:reset-pos", ());
}

fn summon_widget(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("widget") {
        let _ = w.set_ignore_cursor_events(false);
        desktop::set_level(&w, "top");
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    let _ = app.emit("widget:summon", ());
}

fn hide_widget(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("widget") {
        let _ = w.hide();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 重复启动时，把已有的小卡片叫到最前面
            summon_widget(app);
        }))
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            quit_app,
            widget_summon,
            widget_hide,
            widget_reset_pos,
            desktop::widget_set_level,
            glass::glass_attach,
            glass::glass_update,
            glass::glass_theme,
            glass::backdrop_luma,
            wallpaper::wallpaper_sig,
            wallpaper::wallpaper_info
        ])
        .setup(|app| {
            // 初始化桌面摆件窗口样式（ToolWindow + 豁免 Aero Peek / Win+D）
            if let Some(w) = app.get_webview_window("widget") {
                desktop::init_window(&w, true);
            }
            if let Some(w) = app.get_webview_window("detail") {
                desktop::init_window(&w, false);
            }
            if let Some(w) = app.get_webview_window("menu") {
                desktop::init_window(&w, false);
            }

            // 不绑定系统原生白框右键菜单，改为统一的前端磨砂菜单窗口
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("甲 · 八字小组件")
                .on_tray_icon_event(|tray, e| match e {
                    TrayIconEvent::Enter { .. } => {
                        let _ = tray.app_handle().emit("tray:hover", true);
                    }
                    TrayIconEvent::Leave { .. } => {
                        let _ = tray.app_handle().emit("tray:hover", false);
                    }
                    TrayIconEvent::Click {
                        button,
                        button_state: MouseButtonState::Up,
                        position,
                        ..
                    } => match button {
                        MouseButton::Left => summon_widget(tray.app_handle()),
                        MouseButton::Right => {
                            let _ = tray.app_handle().emit(
                                "menu:open-tray",
                                serde_json::json!({
                                    "x": position.x.round() as i32,
                                    "y": position.y.round() as i32,
                                }),
                            );
                        }
                        _ => {}
                    },
                    _ => {}
                });
            if let Ok(icon) = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png")) {
                tray = tray.icon(icon);
            } else if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // 开发调试：BAZI_DEBUG=hepan|cal|ming 时，启动 5 秒后自动打开详情并切到对应标签
            #[cfg(debug_assertions)]
            if let Ok(tab) = std::env::var("BAZI_DEBUG") {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    let _ = handle.emit("debug:tab", tab.clone());
                    if let Some(w) = handle.get_webview_window("widget") {
                        if let Ok(p) = w.outer_position() {
                            let _ = handle.emit(
                                "detail:toggle",
                                serde_json::json!({ "x": p.x + 36, "y": p.y + 36, "w": 330, "h": 140 }),
                            );
                        }
                    }
                    for t in ["hepan", "cal", "ming"].iter().cycle().take(9) {
                        std::thread::sleep(std::time::Duration::from_secs(5));
                        let _ = handle.emit("debug:tab", t.to_string());
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
