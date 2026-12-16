//! 原生实时毛玻璃：用 Windows.UI.Composition 的 HostBackdropBrush + D2D1 GaussianBlurEffect
//! 真实模糊窗口背后的内容（桌面、其他窗口都会实时透出并被柔和模糊），
//! 并用圆角几何裁剪成任意圆角。支持同一窗口内多个独立玻璃面板（slot，例如右键一级+二级浮层）。

#[cfg(windows)]
mod imp {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use windows::core::{implement, Interface, Result, GUID, HSTRING, PCWSTR};
    use windows::Foundation::{IPropertyValue, PropertyValue};
    use windows::Graphics::Effects::{
        IGraphicsEffect, IGraphicsEffectSource, IGraphicsEffectSource_Impl, IGraphicsEffect_Impl,
    };
    use windows::System::DispatcherQueueController;
    use windows::UI::Composition::Desktop::DesktopWindowTarget;
    use windows::UI::Composition::{
        CompositionBrush, CompositionEffectSourceParameter, CompositionRoundedRectangleGeometry,
        Compositor, ContainerVisual, SpriteVisual,
    };
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Direct2D::{
        CLSID_D2D1GaussianBlur, D2D1_GAUSSIANBLUR_OPTIMIZATION_BALANCED,
        D2D1_GAUSSIANBLUR_PROP_STANDARD_DEVIATION,
    };
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWINDOWATTRIBUTE};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        SRCCOPY,
    };
    use windows::Win32::System::WinRT::Composition::ICompositorDesktopInterop;
    use windows::Win32::System::WinRT::Graphics::Direct2D::{
        IGraphicsEffectD2D1Interop, IGraphicsEffectD2D1Interop_Impl,
        GRAPHICS_EFFECT_PROPERTY_MAPPING, GRAPHICS_EFFECT_PROPERTY_MAPPING_DIRECT,
    };
    use windows::Win32::System::WinRT::{
        CreateDispatcherQueueController, DispatcherQueueOptions, DQTAT_COM_NONE,
        DQTYPE_THREAD_CURRENT,
    };
    use windows_numerics::{Vector2, Vector3};

    #[implement(IGraphicsEffect, IGraphicsEffectSource, IGraphicsEffectD2D1Interop)]
    struct GaussianBlurEffect {
        name: RefCell<HSTRING>,
        blur_amount: f32,
        source: IGraphicsEffectSource,
    }

    impl IGraphicsEffectSource_Impl for GaussianBlurEffect_Impl {}

    impl IGraphicsEffect_Impl for GaussianBlurEffect_Impl {
        fn Name(&self) -> Result<HSTRING> {
            Ok(self.name.borrow().clone())
        }
        fn SetName(&self, name: &HSTRING) -> Result<()> {
            *self.name.borrow_mut() = name.clone();
            Ok(())
        }
    }

    impl IGraphicsEffectD2D1Interop_Impl for GaussianBlurEffect_Impl {
        fn GetEffectId(&self) -> Result<GUID> {
            Ok(CLSID_D2D1GaussianBlur)
        }
        fn GetNamedPropertyMapping(
            &self,
            name: &PCWSTR,
            index: *mut u32,
            mapping: *mut GRAPHICS_EFFECT_PROPERTY_MAPPING,
        ) -> Result<()> {
            let s = unsafe { name.to_string().unwrap_or_default() };
            if s == "BlurAmount" {
                unsafe {
                    *index = D2D1_GAUSSIANBLUR_PROP_STANDARD_DEVIATION.0 as u32;
                    *mapping = GRAPHICS_EFFECT_PROPERTY_MAPPING_DIRECT;
                }
                Ok(())
            } else {
                Err(windows::core::Error::from(
                    windows::Win32::Foundation::E_INVALIDARG,
                ))
            }
        }
        fn GetPropertyCount(&self) -> Result<u32> {
            Ok(3)
        }
        fn GetProperty(&self, index: u32) -> Result<IPropertyValue> {
            match index {
                0 => PropertyValue::CreateSingle(self.blur_amount)?.cast(),
                1 => PropertyValue::CreateUInt32(D2D1_GAUSSIANBLUR_OPTIMIZATION_BALANCED.0 as u32)?
                    .cast(),
                // D2D1_BORDER_MODE_HARD = 1
                2 => PropertyValue::CreateUInt32(1)?.cast(),
                _ => Err(windows::core::Error::from(
                    windows::Win32::Foundation::E_INVALIDARG,
                )),
            }
        }
        fn GetSource(&self, index: u32) -> Result<IGraphicsEffectSource> {
            if index == 0 {
                Ok(self.source.clone())
            } else {
                Err(windows::core::Error::from(
                    windows::Win32::Foundation::E_INVALIDARG,
                ))
            }
        }
        fn GetSourceCount(&self) -> Result<u32> {
            Ok(1)
        }
    }

    struct Panel {
        container: ContainerVisual,
        _sprite: SpriteVisual,
        geo: CompositionRoundedRectangleGeometry,
    }
    struct WinTarget {
        _target: DesktopWindowTarget,
        root: ContainerVisual,
        brush: CompositionBrush,
        panels: HashMap<String, Panel>,
    }
    struct State {
        _dq: DispatcherQueueController,
        comp: Compositor,
        wins: HashMap<String, WinTarget>,
    }
    thread_local! {
        static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
    }

    const DWMWA_USE_HOSTBACKDROPBRUSH: DWMWINDOWATTRIBUTE = DWMWINDOWATTRIBUTE(17);

    fn ensure() -> Result<()> {
        STATE.with(|s| {
            if s.borrow().is_none() {
                let opts = DispatcherQueueOptions {
                    dwSize: std::mem::size_of::<DispatcherQueueOptions>() as u32,
                    threadType: DQTYPE_THREAD_CURRENT,
                    apartmentType: DQTAT_COM_NONE,
                };
                let dq = unsafe { CreateDispatcherQueueController(opts)? };
                let comp = Compositor::new()?;
                *s.borrow_mut() = Some(State {
                    _dq: dq,
                    comp,
                    wins: HashMap::new(),
                });
            }
            Ok(())
        })
    }

    fn make_panel(comp: &Compositor, brush: &CompositionBrush) -> Result<Panel> {
        let container = comp.CreateContainerVisual()?;
        let sprite = comp.CreateSpriteVisual()?;
        sprite.SetRelativeSizeAdjustment(Vector2 { X: 1.0, Y: 1.0 })?;
        sprite.SetBrush(brush)?;
        container.Children()?.InsertAtTop(&sprite)?;
        let geo = comp.CreateRoundedRectangleGeometry()?;
        let clip = comp.CreateGeometricClipWithGeometry(&geo)?;
        container.SetClip(&clip)?;
        container.SetSize(Vector2 { X: 0.0, Y: 0.0 })?;
        Ok(Panel {
            container,
            _sprite: sprite,
            geo,
        })
    }

    pub fn attach(hwnd: isize, label: &str, blur_amount: f32) -> Result<()> {
        ensure()?;
        let hwnd = HWND(hwnd as *mut _);
        let on: i32 = 1;
        unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_HOSTBACKDROPBRUSH,
                &on as *const i32 as *const _,
                4,
            )?;
        }
        STATE.with(|s| {
            let mut s = s.borrow_mut();
            let st = s.as_mut().unwrap();
            if st.wins.contains_key(label) {
                return Ok(());
            }
            let interop: ICompositorDesktopInterop = st.comp.cast()?;
            let target = unsafe { interop.CreateDesktopWindowTarget(hwnd, false)? };
            let root = st.comp.CreateContainerVisual()?;
            target.SetRoot(&root)?;

            let source_param: IGraphicsEffectSource =
                CompositionEffectSourceParameter::Create(&HSTRING::from("Backdrop"))?.cast()?;
            let effect: IGraphicsEffect = GaussianBlurEffect {
                name: RefCell::new(HSTRING::from("Blur")),
                blur_amount,
                source: source_param,
            }
            .into();
            let factory = st.comp.CreateEffectFactory(&effect)?;
            let eff_brush = factory.CreateBrush()?;
            let backdrop = st.comp.CreateHostBackdropBrush()?;
            eff_brush.SetSourceParameter(&HSTRING::from("Backdrop"), &backdrop)?;
            let brush: CompositionBrush = eff_brush.cast()?;

            let main = make_panel(&st.comp, &brush)?;
            root.Children()?.InsertAtTop(&main.container)?;
            let mut panels = HashMap::new();
            panels.insert("main".to_string(), main);
            st.wins.insert(
                label.to_string(),
                WinTarget {
                    _target: target,
                    root,
                    brush,
                    panels,
                },
            );
            Ok(())
        })
    }

    pub fn update(
        label: &str,
        slot: &str,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        r: f32,
        o: f32,
    ) -> Result<()> {
        STATE.with(|s| {
            let mut s = s.borrow_mut();
            let Some(st) = s.as_mut() else { return Ok(()) };
            let Some(wt) = st.wins.get_mut(label) else {
                return Ok(());
            };
            if !wt.panels.contains_key(slot) {
                let p = make_panel(&st.comp, &wt.brush)?;
                wt.root.Children()?.InsertAtTop(&p.container)?;
                wt.panels.insert(slot.to_string(), p);
            }
            let it = wt.panels.get(slot).unwrap();
            it.container.SetOffset(Vector3 { X: x, Y: y, Z: 0.0 })?;
            it.container.SetSize(Vector2 { X: w, Y: h })?;
            it.geo.SetSize(Vector2 { X: w, Y: h })?;
            it.geo.SetCornerRadius(Vector2 { X: r, Y: r })?;
            it.container.SetOpacity(o)?;
            Ok(())
        })
    }

    /// 采样卡片外圈（上下左右紧贴卡片边缘 8px 处）的真实屏幕平均亮度 (0.0=纯黑 ~ 1.0=纯白)
    pub fn sample_ring_luma(x: i32, y: i32, w: i32, h: i32) -> Option<f32> {
        if w <= 0 || h <= 0 {
            return None;
        }
        let pad = 10;
        let sx = x - pad;
        let sy = y - pad;
        let sw = w + pad * 2;
        let sh = h + pad * 2;
        unsafe {
            let hdc_screen = GetDC(None);
            if hdc_screen.is_invalid() {
                return None;
            }
            let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
            let hbm = CreateCompatibleBitmap(hdc_screen, sw, sh);
            let old = SelectObject(hdc_mem, hbm.into());
            let ok = BitBlt(hdc_mem, 0, 0, sw, sh, Some(hdc_screen), sx, sy, SRCCOPY).is_ok();

            let mut res = None;
            if ok {
                let mut bi = BITMAPINFO::default();
                bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                bi.bmiHeader.biWidth = sw;
                bi.bmiHeader.biHeight = -sh;
                bi.bmiHeader.biPlanes = 1;
                bi.bmiHeader.biBitCount = 32;
                bi.bmiHeader.biCompression = BI_RGB.0;
                let mut buf = vec![0u8; (sw * sh * 4) as usize];
                if GetDIBits(
                    hdc_mem,
                    hbm,
                    0,
                    sh as u32,
                    Some(buf.as_mut_ptr() as *mut _),
                    &mut bi,
                    DIB_RGB_COLORS,
                ) > 0
                {
                    let mut sum = 0.0f64;
                    let mut cnt = 0u32;
                    let mut add = |px: i32, py: i32| {
                        let px = px.clamp(0, sw - 1);
                        let py = py.clamp(0, sh - 1);
                        let idx = ((py * sw + px) * 4) as usize;
                        let b = buf[idx] as f64 / 255.0;
                        let g = buf[idx + 1] as f64 / 255.0;
                        let r = buf[idx + 2] as f64 / 255.0;
                        sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
                        cnt += 1;
                    };
                    for i in 0..8 {
                        let fx = pad + (w * (i * 2 + 1)) / 16;
                        let fy = pad + (h * (i * 2 + 1)) / 16;
                        add(fx, 2);
                        add(fx, sh - 3);
                        add(2, fy);
                        add(sw - 3, fy);
                    }
                    if cnt > 0 {
                        res = Some((sum / cnt as f64) as f32);
                    }
                }
            }
            SelectObject(hdc_mem, old);
            let _ = DeleteObject(hbm.into());
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            res
        }
    }
}

#[tauri::command]
pub fn glass_attach(window: tauri::WebviewWindow, blur: Option<f32>) -> bool {
    #[cfg(windows)]
    {
        let Ok(h) = window.hwnd() else { return false };
        match imp::attach(h.0 as isize, window.label(), blur.unwrap_or(24.0)) {
            Ok(()) => true,
            Err(e) => {
                eprintln!("glass_attach failed: {e}");
                false
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, blur);
        false
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn glass_update(
    window: tauri::WebviewWindow,
    slot: Option<String>,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    r: f32,
    o: f32,
) {
    #[cfg(windows)]
    {
        let s = slot.as_deref().unwrap_or("main");
        if let Err(e) = imp::update(window.label(), s, x, y, w, h, r, o) {
            eprintln!("glass_update failed: {e}");
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, slot, x, y, w, h, r, o);
    }
}

#[tauri::command]
pub async fn backdrop_luma(x: i32, y: i32, w: i32, h: i32) -> Option<f32> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || imp::sample_ring_luma(x, y, w, h))
            .await
            .ok()
            .flatten()
    }
    #[cfg(target_os = "macos")]
    {
        crate::wallpaper::cached_luma(x, y, w, h)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (x, y, w, h);
        None
    }
}
