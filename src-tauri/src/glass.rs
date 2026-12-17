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

#[cfg(target_os = "macos")]
mod mac_imp {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::{msg_send, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{
        NSAppearance, NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
        NSAutoresizingMaskOptions, NSColor, NSView, NSVisualEffectBlendingMode,
        NSVisualEffectMaterial, NSVisualEffectState, NSVisualEffectView, NSWindow,
        NSWindowOrderingMode,
    };
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};
    use objc2_core_graphics::{CGMutablePath, CGPath};
    use objc2_foundation::{ns_string, NSArray, NSNumber, NSPoint, NSRect, NSSize};
    use objc2_quartz_core::{
        kCACornerCurveCircular, kCAFillRuleEvenOdd, CALayer, CAShapeLayer, CATransaction,
    };
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::ptr;
    use std::sync::mpsc;

    enum MacPanel {
        /// 原生 CoreAnimation 阴影（带 EvenOdd 镂空遮罩，杜绝 WebKit 透明 box-shadow 四角方影且不污染玻璃通透感）
        /// + 外层普通 CALayer 圆角裁剪 + 内层 CABackdropLayer 实时高斯模糊
        Backdrop {
            shadow_clip: Retained<CALayer>,
            shadow_mask: Retained<CAShapeLayer>,
            shadow_caster: Retained<CALayer>,
            container: Retained<CALayer>,
            backdrop: Retained<CALayer>,
            last_opacity: f32,
        },
        /// 兜底：标准公开 NSVisualEffectView
        Vev(Retained<NSVisualEffectView>),
    }

    struct MacWinTarget {
        ns_window: Retained<NSWindow>,
        host_view: Retained<NSView>,
        /// 保活窗口级 BehindWindow 合成的 1×1 透明探针视图（确保 WindowServer 持续向窗口提供实时背景帧）
        _backdrop_keeper: Retained<NSVisualEffectView>,
        blur_radius: f64,
        panels: HashMap<String, MacPanel>,
        dark: bool,
    }

    thread_local! {
        static MAC_STATE: RefCell<HashMap<String, MacWinTarget>> = RefCell::new(HashMap::new());
    }

    fn apply_vev_material(vev: &NSVisualEffectView, dark: bool) {
        let name = unsafe {
            if dark {
                NSAppearanceNameDarkAqua
            } else {
                NSAppearanceNameAqua
            }
        };
        if let Some(app) = NSAppearance::appearanceNamed(name) {
            vev.setAppearance(Some(&app));
        }
        vev.setMaterial(if dark {
            NSVisualEffectMaterial::HUDWindow
        } else {
            NSVisualEffectMaterial::Menu
        });
    }

    fn apply_shadow_style(caster: &CALayer, dark: bool, opacity: f32) {
        let base = if dark { 0.34f32 } else { 0.16f32 };
        caster.setShadowOpacity((base * opacity).clamp(0.0, 1.0));
        caster.setShadowRadius(if dark { 18.0 } else { 15.0 });
        caster.setShadowOffset(CGSize::new(0.0, -5.0));
    }

    fn make_backdrop_layer(blur_radius: f64) -> Option<Retained<CALayer>> {
        let backdrop_cls = AnyClass::get(c"CABackdropLayer")?;
        let filter_cls = AnyClass::get(c"CAFilter")?;
        unsafe {
            let layer: Option<Retained<CALayer>> = msg_send![backdrop_cls, layer];
            let layer = layer?;
            let yes = NSNumber::numberWithBool(true);
            let scale = NSNumber::numberWithDouble(0.5);
            let _: () = msg_send![&*layer, setValue: &*yes, forKey: ns_string!("windowServerAware")];
            let _: () = msg_send![&*layer, setValue: &*scale, forKey: ns_string!("scale")];

            let blur: Option<Retained<AnyObject>> =
                msg_send![filter_cls, filterWithType: ns_string!("gaussianBlur")];
            let sat: Option<Retained<AnyObject>> =
                msg_send![filter_cls, filterWithType: ns_string!("colorSaturate")];
            let (Some(blur), Some(sat)) = (blur, sat) else {
                return None;
            };
            let r_num = NSNumber::numberWithDouble(blur_radius);
            let sat_num = NSNumber::numberWithDouble(1.75);
            let _: () = msg_send![&*blur, setValue: &*r_num, forKey: ns_string!("inputRadius")];
            let _: () = msg_send![&*blur, setValue: &*yes, forKey: ns_string!("inputNormalizeEdges")];
            let _: () = msg_send![&*sat, setValue: &*sat_num, forKey: ns_string!("inputAmount")];

            let filters = NSArray::from_retained_slice(&[blur, sat]);
            layer.setFilters(Some(&filters));
            Some(layer)
        }
    }

    fn make_panel(
        mtm: MainThreadMarker,
        host_view: &NSView,
        content_view: &NSView,
        blur_radius: f64,
        dark: bool,
    ) -> MacPanel {
        if let Some(backdrop) = make_backdrop_layer(blur_radius) {
            if let Some(host_layer) = host_view.layer() {
                let shadow_clip = CALayer::layer();
                shadow_clip.setMasksToBounds(false);
                shadow_clip.setHidden(true);

                let shadow_mask = CAShapeLayer::layer();
                unsafe {
                    shadow_mask.setFillRule(kCAFillRuleEvenOdd);
                    shadow_clip.setMask(Some(&**shadow_mask));
                }

                let shadow_caster = CALayer::layer();
                shadow_caster.setMasksToBounds(false);
                apply_shadow_style(&shadow_caster, dark, 1.0);
                shadow_clip.addSublayer(&shadow_caster);
                host_layer.addSublayer(&shadow_clip);

                let container = CALayer::layer();
                container.setMasksToBounds(true);
                container.setHidden(true);
                unsafe {
                    container.setCornerCurve(kCACornerCurveCircular);
                }
                container.addSublayer(&backdrop);
                host_layer.addSublayer(&container);
                return MacPanel::Backdrop {
                    shadow_clip,
                    shadow_mask,
                    shadow_caster,
                    container,
                    backdrop,
                    last_opacity: 1.0,
                };
            }
        }
        let vev = NSVisualEffectView::initWithFrame(
            NSVisualEffectView::alloc(mtm),
            NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0)),
        );
        vev.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
        vev.setState(NSVisualEffectState::Active);
        vev.setWantsLayer(true);
        vev.setHidden(true);
        apply_vev_material(&vev, dark);
        let view_ref: &NSView = &*vev;
        content_view.addSubview_positioned_relativeTo(view_ref, NSWindowOrderingMode::Below, None);
        MacPanel::Vev(vev)
    }

    fn attach_on_main(
        mtm: MainThreadMarker,
        ns_win_ptr: usize,
        label: String,
        blur_radius: f64,
    ) -> bool {
        let Some(ns_win) = (unsafe { Retained::retain(ns_win_ptr as *mut NSWindow) }) else {
            return false;
        };
        ns_win.setOpaque(false);
        ns_win.setBackgroundColor(Some(&NSColor::clearColor()));
        ns_win.setHasShadow(false);

        let Some(content_view) = ns_win.contentView() else {
            return false;
        };
        content_view.setWantsLayer(true);

        MAC_STATE.with(|s| {
            let mut map = s.borrow_mut();
            if map.contains_key(&label) {
                return true;
            }
            let bounds = content_view.bounds();
            let host_view = NSView::initWithFrame(NSView::alloc(mtm), bounds);
            host_view.setAutoresizingMask(
                NSAutoresizingMaskOptions::ViewWidthSizable
                    | NSAutoresizingMaskOptions::ViewHeightSizable,
            );
            host_view.setWantsLayer(true);
            content_view.addSubview_positioned_relativeTo(
                &host_view,
                NSWindowOrderingMode::Below,
                None,
            );

            // 1×1 透明 BehindWindow 探针视图，确保 WindowServer 为该 NSWindow 保持实时背景缓冲
            let keeper = NSVisualEffectView::initWithFrame(
                NSVisualEffectView::alloc(mtm),
                NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(1.0, 1.0)),
            );
            keeper.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
            keeper.setState(NSVisualEffectState::Active);
            keeper.setAlphaValue(0.001);
            let keeper_ref: &NSView = &*keeper;
            content_view.addSubview_positioned_relativeTo(
                keeper_ref,
                NSWindowOrderingMode::Below,
                None,
            );

            let main = make_panel(mtm, &host_view, &content_view, blur_radius, false);
            let mut panels = HashMap::new();
            panels.insert("main".to_string(), main);
            map.insert(
                label,
                MacWinTarget {
                    ns_window: ns_win,
                    host_view,
                    _backdrop_keeper: keeper,
                    blur_radius,
                    panels,
                    dark: false,
                },
            );
            true
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn update_on_main(
        mtm: MainThreadMarker,
        label: &str,
        slot: &str,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        r: f32,
        o: f32,
    ) {
        MAC_STATE.with(|s| {
            let mut map = s.borrow_mut();
            let Some(wt) = map.get_mut(label) else {
                return;
            };
            let Some(content_view) = wt.ns_window.contentView() else {
                return;
            };
            let bounds = content_view.bounds();
            wt.host_view.setFrame(bounds);

            if !wt.panels.contains_key(slot) {
                let p = make_panel(mtm, &wt.host_view, &content_view, wt.blur_radius, wt.dark);
                wt.panels.insert(slot.to_string(), p);
            }
            let dark = wt.dark;
            let scale = wt.ns_window.backingScaleFactor().max(1.0);
            let panel = wt.panels.get_mut(slot).unwrap();

            let x_pt = (x as f64) / scale;
            let y_pt = (y as f64) / scale;
            let w_pt = (w as f64) / scale;
            let h_pt = (h as f64) / scale;
            let r_pt = ((r as f64) / scale).min(w_pt * 0.5).min(h_pt * 0.5);

            let hide = w_pt <= 0.5 || h_pt <= 0.5 || o <= 0.005;
            let appkit_y = if content_view.isFlipped() {
                y_pt
            } else {
                bounds.size.height - y_pt - h_pt
            };

            match panel {
                MacPanel::Backdrop {
                    shadow_clip,
                    shadow_mask,
                    shadow_caster,
                    container,
                    backdrop,
                    last_opacity,
                } => {
                    CATransaction::begin();
                    CATransaction::setDisableActions(true);
                    if hide {
                        shadow_clip.setHidden(true);
                        container.setHidden(true);
                    } else {
                        let o_clamped = o.clamp(0.0, 1.0);
                        *last_opacity = o_clamped;
                        let card_rect = CGRect::new(
                            CGPoint::new(x_pt, appkit_y),
                            CGSize::new(w_pt, h_pt),
                        );
                        let local_rect = CGRect::new(
                            CGPoint::new(0.0, 0.0),
                            CGSize::new(w_pt, h_pt),
                        );
                        let win_rect = CGRect::new(
                            CGPoint::new(0.0, 0.0),
                            CGSize::new(bounds.size.width, bounds.size.height),
                        );

                        // 更新外围圆角阴影 + 内部 EvenOdd 镂空遮罩
                        shadow_clip.setFrame(win_rect);
                        shadow_mask.setFrame(win_rect);
                        shadow_mask.setContentsScale(scale);
                        let cutout = CGMutablePath::new();
                        unsafe {
                            CGMutablePath::add_rect(Some(&*cutout), ptr::null(), win_rect);
                            CGMutablePath::add_rounded_rect(
                                Some(&*cutout),
                                ptr::null(),
                                card_rect,
                                r_pt,
                                r_pt,
                            );
                        }
                        shadow_mask.setPath(Some(&**cutout));

                        shadow_caster.setFrame(card_rect);
                        let shadow_path =
                            unsafe { CGPath::with_rounded_rect(local_rect, r_pt, r_pt, ptr::null()) };
                        shadow_caster.setShadowPath(Some(&*shadow_path));
                        apply_shadow_style(shadow_caster, dark, o_clamped);
                        shadow_clip.setHidden(false);

                        // 更新圆角裁剪容器与 CABackdropLayer
                        container.setFrame(card_rect);
                        container.setCornerRadius(r_pt);
                        container.setOpacity(o_clamped);
                        container.setHidden(false);
                        backdrop.setFrame(local_rect);
                    }
                    CATransaction::commit();
                }
                MacPanel::Vev(vev) => {
                    if hide {
                        vev.setHidden(true);
                    } else {
                        vev.setFrame(NSRect::new(
                            NSPoint::new(x_pt, appkit_y),
                            NSSize::new(w_pt, h_pt),
                        ));
                        vev.setAlphaValue((o as f64).clamp(0.0, 1.0));
                        vev.setHidden(false);
                        if let Some(layer) = vev.layer() {
                            layer.setCornerRadius(r_pt);
                            layer.setMasksToBounds(true);
                            unsafe {
                                layer.setCornerCurve(kCACornerCurveCircular);
                            }
                        }
                    }
                }
            }
        });
    }

    fn set_theme_on_main(label: &str, dark: bool) {
        MAC_STATE.with(|s| {
            let mut map = s.borrow_mut();
            let Some(wt) = map.get_mut(label) else {
                return;
            };
            if wt.dark == dark {
                return;
            }
            wt.dark = dark;
            CATransaction::begin();
            CATransaction::setDisableActions(true);
            for panel in wt.panels.values() {
                match panel {
                    MacPanel::Backdrop {
                        shadow_caster,
                        last_opacity,
                        ..
                    } => {
                        apply_shadow_style(shadow_caster, dark, *last_opacity);
                    }
                    MacPanel::Vev(vev) => {
                        apply_vev_material(vev, dark);
                    }
                }
            }
            CATransaction::commit();
        });
    }

    pub fn attach(window: &tauri::WebviewWindow, blur: f32) -> bool {
        let Ok(raw) = window.ns_window() else {
            return false;
        };
        let ptr = raw as usize;
        let label = window.label().to_string();
        let blur_radius = (blur as f64).clamp(12.0, 36.0);
        if let Some(mtm) = MainThreadMarker::new() {
            attach_on_main(mtm, ptr, label, blur_radius)
        } else {
            let (tx, rx) = mpsc::sync_channel(1);
            if window
                .run_on_main_thread(move || {
                    let ok = MainThreadMarker::new()
                        .map(|mtm| attach_on_main(mtm, ptr, label, blur_radius))
                        .unwrap_or(false);
                    let _ = tx.send(ok);
                })
                .is_err()
            {
                return false;
            }
            rx.recv().unwrap_or(false)
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update(
        window: &tauri::WebviewWindow,
        slot: &str,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        r: f32,
        o: f32,
    ) {
        let label = window.label().to_string();
        let slot = slot.to_string();
        if let Some(mtm) = MainThreadMarker::new() {
            update_on_main(mtm, &label, &slot, x, y, w, h, r, o);
        } else {
            let _ = window.run_on_main_thread(move || {
                if let Some(mtm) = MainThreadMarker::new() {
                    update_on_main(mtm, &label, &slot, x, y, w, h, r, o);
                }
            });
        }
    }

    pub fn set_theme(window: &tauri::WebviewWindow, dark: bool) {
        let label = window.label().to_string();
        if MainThreadMarker::new().is_some() {
            set_theme_on_main(&label, dark);
        } else {
            let _ = window.run_on_main_thread(move || {
                set_theme_on_main(&label, dark);
            });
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
    #[cfg(target_os = "macos")]
    {
        mac_imp::attach(&window, blur.unwrap_or(24.0))
    }
    #[cfg(not(any(windows, target_os = "macos")))]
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
    #[cfg(target_os = "macos")]
    {
        let s = slot.as_deref().unwrap_or("main");
        mac_imp::update(&window, s, x, y, w, h, r, o);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (window, slot, x, y, w, h, r, o);
    }
}

#[tauri::command]
pub fn glass_theme(window: tauri::WebviewWindow, dark: bool) {
    #[cfg(target_os = "macos")]
    {
        mac_imp::set_theme(&window, dark);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, dark);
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
