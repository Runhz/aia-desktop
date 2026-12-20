use crate::*;
pub use std::ptr::{null, null_mut};
use std::sync::{
    atomic::{AtomicBool, Ordering::SeqCst},
    Condvar,
};
pub use windows_sys::Win32::{
    Foundation::*,
    Graphics::Gdi::*,
    System::{DataExchange::*, Memory::*, Registry::*},
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};
pub static VISIBLE: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());
pub static DETACHED: AtomicBool = AtomicBool::new(false);
pub static FULLSCREEN: AtomicBool = AtomicBool::new(false);
pub static COMPACT: AtomicBool = AtomicBool::new(true);
pub static ORB_READY: AtomicBool = AtomicBool::new(false);
static PREPARING: AtomicBool = AtomicBool::new(false);
static DRAG: AtomicBool = AtomicBool::new(false);
pub fn can_save_position() -> bool {
    !DETACHED.load(SeqCst)
        && !FULLSCREEN.load(SeqCst)
        && !DRAG.load(SeqCst)
        && !DOCK_PATH
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|p| p.started.elapsed() < Duration::from_secs(2))
}
// The WebView owns the transition. A second DWM fade leaves a ghost ball
// over the moving mark and briefly reveals the old layout after a resize.
#[link(name = "dwmapi")]
extern "system" {
    fn DwmFlush() -> i32;
    fn DwmSetWindowAttribute(h: HWND, attribute: u32, value: *const i32, size: u32) -> i32;
}
fn own_motion(h: HWND) {
    const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;
    unsafe {
        DwmSetWindowAttribute(h, DWMWA_TRANSITIONS_FORCEDISABLED, &1, 4);
    }
}
// WebView2 discards its swap chain for a frame on a native fullscreen resize.
// Hold just the visible panel in compositor memory until the new surface paints.
static PANEL: Mutex<Option<(i32, i32, i32, i32, i32)>> = Mutex::new(None);
static COVER: Mutex<Option<std::sync::mpsc::Sender<()>>> = Mutex::new(None);
pub fn release_cover() {
    if let Some(stop) = COVER.lock().unwrap().take() {
        // Wait for DWM to compose the resized WebView before removing the cover.
        unsafe {
            DwmFlush();
        }
        let _ = stop.send(());
    }
}
pub async fn cover_panel(w: &W, entering: bool) -> bool {
    release_cover();
    let owner = hwnd(w) as usize;
    let (ready, wait) = tokio::sync::oneshot::channel();
    let (stop, done) = std::sync::mpsc::channel();
    *COVER.lock().unwrap() = Some(stop);
    std::thread::spawn(move || unsafe {
        let owner = owner as HWND;
        if entering {
            let mut r = std::mem::zeroed();
            if GetWindowRect(owner, &mut r) == 0 {
                return;
            }
            let d = (r.right - r.left) as f64 / 648.;
            let px = |x: f64| (x * d).round() as i32;
            *PANEL.lock().unwrap() = Some((
                // Include the same 10px shadow margin as the expanded window
                // region so the outline does not disappear during handoff.
                r.left + px(88.),
                r.top + px(52.),
                px(472.),
                px(586.),
                px(46.),
            ));
        }
        let Some((x, y, width, height, diameter)) = *PANEL.lock().unwrap() else {
            return;
        };
        if GetForegroundWindow() != owner || width <= 0 || height <= 0 {
            return;
        }
        let dc = GetDC(null_mut());
        let mem = CreateCompatibleDC(dc);
        let image = CreateCompatibleBitmap(dc, width, height);
        let old = SelectObject(mem, image);
        if !image.is_null() && BitBlt(mem, 0, 0, width, height, dc, x, y, SRCCOPY | CAPTUREBLT) != 0
        {
            let h = CreateWindowExW(
                WS_EX_LAYERED
                    | WS_EX_NOACTIVATE
                    | WS_EX_TRANSPARENT
                    | WS_EX_TOOLWINDOW
                    | WS_EX_TOPMOST,
                wide("STATIC").as_ptr(),
                null(),
                WS_POPUP,
                x,
                y,
                width,
                height,
                null_mut(),
                null_mut(),
                null_mut(),
                null(),
            );
            if !h.is_null() {
                own_motion(h);
                let region = CreateRoundRectRgn(0, 0, width + 1, height + 1, diameter, diameter);
                if SetWindowRgn(h, region, 0) == 0 {
                    DeleteObject(region);
                }
                if UpdateLayeredWindow(
                    h,
                    dc,
                    &POINT { x, y },
                    &SIZE {
                        cx: width,
                        cy: height,
                    },
                    mem,
                    &POINT { x: 0, y: 0 },
                    0,
                    null(),
                    ULW_OPAQUE,
                ) != 0
                {
                    ShowWindow(h, SW_SHOWNOACTIVATE);
                    DwmFlush();
                    let _ = ready.send(());
                    let _ = done.recv_timeout(Duration::from_millis(650));
                    DestroyWindow(h);
                } else {
                    DestroyWindow(h);
                }
            }
        }
        SelectObject(mem, old);
        DeleteObject(image);
        DeleteDC(mem);
        ReleaseDC(null_mut(), dc);
    });
    wait.await.is_ok()
}
pub fn hwnd(w: &W) -> HWND {
    w.hwnd().unwrap().0.cast()
}
pub fn cursor() -> POINT {
    unsafe {
        let mut p = std::mem::zeroed();
        GetCursorPos(&mut p);
        p
    }
}
pub fn monitor(p: POINT) -> MONITORINFO {
    unsafe {
        let mut m: MONITORINFO = std::mem::zeroed();
        m.cbSize = size_of::<MONITORINFO>() as _;
        GetMonitorInfoW(MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST), &mut m);
        m
    }
}
pub fn primary() -> RECT {
    monitor(POINT { x: 0, y: 0 }).rcWork
}
pub fn scale(a: &A, p: POINT) -> f64 {
    a.monitor_from_point(p.x as _, p.y as _)
        .ok()
        .flatten()
        .map_or(1., |m| m.scale_factor())
}
pub fn show(a: &A, on: bool) -> R<()> {
    let w = mainwin(a);
    if on {
        w.show()?
    } else {
        w.hide()?;
        hide_native(&w);
    }
    *VISIBLE.0.lock().unwrap() = on;
    VISIBLE.1.notify_one();
    Ok(())
}
// Tao rewrites extended styles during show and fullscreen transitions.
// Update only the shell flags and keep normal activation and keyboard input.
fn utility_style(style: u32) -> u32 {
    (style & !WS_EX_APPWINDOW) | WS_EX_TOOLWINDOW
}

fn ensure_utility_window(w: &W) {
    unsafe {
        let h = hwnd(w);
        let style = GetWindowLongW(h, GWL_EXSTYLE) as u32;
        if utility_style(style) != style {
            let window = w.clone();
            let _ = w.run_on_main_thread(move || {
                let h = hwnd(&window);
                let current = GetWindowLongW(h, GWL_EXSTYLE) as u32;
                if current != utility_style(current) {
                    SetWindowLongW(h, GWL_EXSTYLE, utility_style(current) as i32);
                }
            });
        }
    }
}

#[test]
fn utility_style_preserves_pin_and_input_flags() {
    let flags = WS_EX_TOPMOST | WS_EX_ACCEPTFILES | WS_EX_WINDOWEDGE;
    let expected = flags | WS_EX_TOOLWINDOW;
    assert_eq!(utility_style(flags | WS_EX_APPWINDOW), expected);
    assert_eq!(utility_style(expected), expected);
}

#[test]
#[ignore = "requires an interactive Explorer desktop"]
fn detect_live_desktop_windows() {
    unsafe {
        assert!(desktop_host(GetShellWindow()));
        assert!(!desktop_host(null_mut()));
        let class = wide("WinUIDesktopWin32WindowClass");
        let mut window = null_mut();
        let mut groups = 0;
        loop {
            window = FindWindowExW(null_mut(), window, class.as_ptr(), null());
            if window.is_null() {
                break;
            }
            if IsWindowVisible(window) != 0 && desktop_host(window) {
                groups += 1;
            }
        }
        println!("Explorer recognized, visible DeskBox groups: {groups}");
    }
}

pub fn hit_loop(a: A) {
    std::thread::spawn(move || {
        let w = mainwin(&a);
        let h = hwnd(&w);
        own_motion(h);
        let mut last_region = None;
        let mut foreground = null_mut();
        let mut down = false;
        let mut raised = false;
        let mut desktop_boost = false;
        let mut lower_after = None;
        let mut verify = Instant::now();
        loop {
            let mut visible = VISIBLE.0.lock().unwrap();
            while !*visible {
                last_region = None;
                foreground = null_mut();
                raised = false;
                lower_after = None;
                let (guard, timeout) = VISIBLE
                    .1
                    .wait_timeout(visible, Duration::from_millis(300))
                    .unwrap();
                visible = guard;
                if timeout.timed_out() && !*visible && !DRAG.load(SeqCst) && !PREPARING.load(SeqCst)
                {
                    drop(visible);
                    unsafe {
                        if desktop_host(GetForegroundWindow()) {
                            if let Some(ball) = a.get_webview_window("orb") {
                                let handle = hwnd(&ball);
                                if IsIconic(handle) != 0 || IsWindowVisible(handle) == 0 {
                                    ShowWindowAsync(handle, SW_SHOWNOACTIVATE);
                                }
                            }
                        }
                    }
                    visible = VISIBLE.0.lock().unwrap();
                }
            }
            drop(visible);
            unsafe {
                let mut r = std::mem::zeroed();
                if GetWindowRect(h, &mut r) == 0 {
                    break;
                }
                let p = cursor();
                let d = (r.right - r.left) as f64 / 648.;
                // A window region participates in the very first pointer hit.
                // Changing WS_EX_LAYERED on hover tears down WebView composition.
                let hit = a.state::<State>().hit.lock().unwrap().current();
                let bounds = |b: Rect| {
                    let pad = 10.;
                    (
                        ((b.x - pad) * d).floor() as i32,
                        ((b.y - pad) * d).floor() as i32,
                        ((b.x + b.width + pad) * d).ceil() as i32,
                        ((b.y + b.height + pad) * d).ceil() as i32,
                    )
                };
                let region = if FULLSCREEN.load(SeqCst)
                    || hit.rect.width <= 0.
                    || ((r.bottom - r.top) as f64) < 635. * d
                    || (r.bottom - r.top) as f64 > 645. * d
                {
                    None
                } else {
                    Some((bounds(hit.rect), hit.toast.map(bounds)))
                };
                if region != last_region {
                    let mask = if let Some(((l, t, right, b), toast)) = region {
                        let shape =
                            CreateRoundRectRgn(l, t, right, b, (46. * d) as i32, (46. * d) as i32);
                        if let Some((x, y, x2, y2)) = toast {
                            let extra = CreateRectRgn(x, y, x2, y2);
                            CombineRgn(shape, shape, extra, RGN_OR);
                            DeleteObject(extra);
                        }
                        shape
                    } else {
                        null_mut()
                    };
                    if SetWindowRgn(h, mask, 1) != 0 {
                        last_region = region;
                    } else if !mask.is_null() {
                        DeleteObject(mask);
                    }
                }
                let was_down = down;
                down = GetAsyncKeyState(VK_LBUTTON as _) < 0;

                // Explorer can move the desktop above us during Show Desktop.
                // Check shell identity only on activation or a fresh desktop click.
                let fg = GetForegroundWindow();
                let changed = fg != foreground;
                foreground = fg;
                let check = Instant::now() >= verify;
                if check {
                    verify = Instant::now() + Duration::from_millis(240);
                    if COMPACT.load(SeqCst) && !DETACHED.load(SeqCst) && !DRAG.load(SeqCst) {
                        ensure_utility_window(&w);
                    }
                }
                // Explorer can reject HWND_TOP while it owns the foreground.
                // Release a temporary boost on focus change, never a user's pin.
                if desktop_boost && (changed || !COMPACT.load(SeqCst) || DETACHED.load(SeqCst)) {
                    desktop_boost = false;
                    if !DETACHED.load(SeqCst) {
                        SetWindowPos(
                            h,
                            HWND_NOTOPMOST,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS,
                        );
                    }
                }
                if DETACHED.load(SeqCst) || !COMPACT.load(SeqCst) || DRAG.load(SeqCst) {
                    raised = false;
                    lower_after = None;
                } else if changed || check || down != was_down || lower_after.is_some() {
                    let clicked =
                        down != was_down && desktop_host(GetAncestor(WindowFromPoint(p), GA_ROOT));
                    let desktop = desktop_host(fg);
                    // Explorer may reorder its children after the activation event.
                    // Probe the visible capsule, not the transparent HWND centre.
                    let centre = POINT {
                        x: (r.left + r.right) / 2,
                        y: r.bottom - (36. * d).round() as i32,
                    };
                    let over = GetAncestor(WindowFromPoint(centre), GA_ROOT);
                    let hidden = IsIconic(h) != 0 || IsWindowVisible(h) == 0;
                    let covered = over != h && desktop_host(over);
                    if clicked || desktop {
                        lower_after = None;
                        if clicked || changed || !raised || hidden || covered {
                            if hidden {
                                ShowWindowAsync(h, SW_SHOWNOACTIVATE);
                            }
                            let boost = desktop
                                && covered
                                && raised
                                && GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST == 0;
                            let moved = SetWindowPos(
                                h,
                                if boost { HWND_TOPMOST } else { HWND_TOP },
                                0,
                                0,
                                0,
                                0,
                                SWP_NOACTIVATE
                                    | SWP_NOMOVE
                                    | SWP_NOSIZE
                                    | SWP_ASYNCWINDOWPOS
                                    | SWP_SHOWWINDOW,
                            );
                            desktop_boost |= boost && moved != 0;
                            raised = true;
                        }
                    } else if covered && !hidden && !shell_popup(fg) {
                        // A different monitor may still own focus. Repair just
                        // the order relative to the covering desktop host.
                        let previous = GetWindow(over, GW_HWNDPREV);
                        if previous != h
                            && GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST == 0
                        {
                            SetWindowPos(
                                h,
                                previous,
                                0,
                                0,
                                0,
                                0,
                                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS,
                            );
                        }
                        lower_after = None;
                    } else if raised && fg != h && !fg.is_null() && !shell_popup(fg) {
                        // Desktop menus, taskbar and transient focus changes must
                        // not send the widget behind the desktop.
                        let deadline = lower_after
                            .get_or_insert_with(|| Instant::now() + Duration::from_millis(100));
                        if Instant::now() >= *deadline {
                            lower_after = None;
                            raised = false;
                            if GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST == 0 {
                                bottom(&w);
                            }
                        }
                    } else {
                        lower_after = None;
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(16))
        }
    });
}
// SWP_SHOWWINDOW does not update Tao's cached VISIBLE flag.
fn hide_native(w: &W) {
    unsafe {
        SetWindowPos(
            hwnd(w),
            null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_HIDEWINDOW,
        );
    }
}
fn window_class(h: HWND) -> String {
    let mut name = [0u16; 128];
    let n = unsafe { GetClassNameW(h, name.as_mut_ptr(), name.len() as i32) };
    String::from_utf16_lossy(&name[..n as usize])
}
fn shell_popup(h: HWND) -> bool {
    matches!(
        window_class(h).as_str(),
        "#32768" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Xaml_WindowedPopupClass"
    )
}
fn desktop_host(h: HWND) -> bool {
    if h.is_null() {
        return false;
    }
    unsafe {
        let shell = GetShellWindow();
        if h == shell {
            return true;
        }
        match window_class(h).as_str() {
            "WorkerW" | "Progman" => {
                let mut pid = 0;
                let mut explorer = 0;
                GetWindowThreadProcessId(h, &mut pid);
                GetWindowThreadProcessId(shell, &mut explorer);
                pid != 0 && pid == explorer
            }
            // DeskBox desktop groups use a WinUI tool window. Do not treat
            // normal WinUI application windows as the desktop.
            "WinUIDesktopWin32WindowClass"
                if GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW != 0 =>
            {
                use windows_sys::Win32::System::Threading::*;
                let mut pid = 0;
                GetWindowThreadProcessId(h, &mut pid);
                let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if process.is_null() {
                    return false;
                }
                let mut path = [0u16; 1024];
                let mut len = path.len() as u32;
                let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
                CloseHandle(process);
                ok != 0
                    && String::from_utf16_lossy(&path[..len as usize])
                        .rsplit('\\')
                        .next()
                        .is_some_and(|name| name.eq_ignore_ascii_case("DeskBox.exe"))
            }
            _ => false,
        }
    }
}
// Keep the capsule behind normal windows, but above Explorer's desktop view.
pub fn bottom(w: &W) {
    unsafe {
        let h = hwnd(w);
        if desktop_host(GetForegroundWindow()) || !COMPACT.load(SeqCst) || DETACHED.load(SeqCst) {
            return;
        }
        let view = wide("SHELLDLL_DefView");
        let mut desktop = GetShellWindow();
        let mut worker = null_mut();
        let class = wide("WorkerW");
        while !desktop.is_null()
            && FindWindowExW(desktop, null_mut(), view.as_ptr(), null()).is_null()
        {
            worker = FindWindowExW(null_mut(), worker, class.as_ptr(), null());
            if worker.is_null() {
                break;
            }
            if IsWindowVisible(worker) != 0
                && !FindWindowExW(worker, null_mut(), view.as_ptr(), null()).is_null()
            {
                desktop = worker;
                break;
            }
        }
        let after = if desktop.is_null() {
            HWND_BOTTOM
        } else {
            GetWindow(desktop, GW_HWNDPREV)
        };
        if after != h {
            SetWindowPos(
                h,
                after,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}
fn glide(from: i32, to: i32, t: f64) -> i32 {
    let k = glide_progress(t);
    (from as f64 + (to as f64 - from as f64) * k).round() as i32
}

// The panel and its native position use the same WebView frame clock.
// Only the main window can start a path, and the target is always computed here.
struct DockPath {
    from: (i32, i32),
    to: (i32, i32),
    last: (i32, i32),
    started: Instant,
}
static DOCK_PATH: Mutex<Option<DockPath>> = Mutex::new(None);

pub fn dock_frame(a: &A, w: &W, progress: f64) -> R<bool> {
    if w.label() != "main"
        || COMPACT.load(SeqCst)
        || DRAG.load(SeqCst)
        || FULLSCREEN.load(SeqCst)
        || !(0.0..=1.).contains(&progress)
    {
        return Ok(false);
    }
    let h = hwnd(w);
    if progress == 0. {
        let mut r = unsafe { std::mem::zeroed() };
        if unsafe { GetWindowRect(h, &mut r) } == 0 {
            return Ok(false);
        }
        let home = primary();
        let d = scale(a, POINT { x: 0, y: 0 });
        let from = (r.left, r.top);
        let to = (
            (home.left + home.right) / 2 - (324. * d) as i32,
            home.bottom - (640. * d) as i32,
        );
        *DOCK_PATH.lock().unwrap() = (from != to).then(|| DockPath {
            from,
            to,
            last: from,
            started: Instant::now(),
        });
        return Ok(from != to);
    }
    let next = {
        let mut path = DOCK_PATH.lock().unwrap();
        let Some(p) = path.as_mut() else {
            return Ok(false);
        };
        if p.started.elapsed() > Duration::from_secs(2) {
            *path = None;
            return Ok(false);
        }
        let next = (
            glide(p.from.0, p.to.0, progress),
            glide(p.from.1, p.to.1, progress),
        );
        if next == p.last {
            return Ok(true);
        }
        p.last = next;
        next
    };
    // Do not queue positions. Acknowledge this frame only after it has moved.
    Ok(unsafe {
        SetWindowPos(
            h,
            null_mut(),
            next.0,
            next.1,
            0,
            0,
            SWP_NOZORDER | SWP_NOSIZE | SWP_NOACTIVATE,
        ) != 0
    })
}

pub fn return_to_dock(a: &A, w: &W, animate: bool) -> R<()> {
    if DRAG.swap(true, SeqCst) {
        return Err("请先结束拖动".into());
    }
    struct Release;
    impl Drop for Release {
        fn drop(&mut self) {
            DRAG.store(false, SeqCst)
        }
    }
    let _release = Release;
    if animate {
        let pos = w.outer_position()?;
        let home = primary();
        let d = scale(a, POINT { x: 0, y: 0 });
        // Only the native orb uses a separate clock (tray action).
        let size = w.outer_size()?;
        let (x, y) = centered_origin(
            POINT {
                x: (home.left + home.right) / 2,
                y: home.bottom - (36. * d).round() as i32,
            },
            size.width,
            size.height,
        );
        if (pos.x, pos.y) != (x, y) {
            let h = hwnd(w);
            use windows_sys::Win32::System::Threading::*;
            let timer = unsafe {
                CreateWaitableTimerExW(
                    null(),
                    null(),
                    CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                    TIMER_ALL_ACCESS,
                )
            };
            let frame = Duration::from_nanos(1_000_000_000 / 120);
            let start = Instant::now();
            let mut last = (pos.x, pos.y);
            loop {
                let t = (start.elapsed().as_secs_f64() / 0.34).min(1.);
                let next = (glide(pos.x, x, t), glide(pos.y, y, t));
                if next != last {
                    unsafe {
                        if SetWindowPos(
                            h,
                            null_mut(),
                            next.0,
                            next.1,
                            0,
                            0,
                            SWP_NOZORDER | SWP_NOSIZE | SWP_NOACTIVATE,
                        ) == 0
                        {
                            break;
                        }
                    }
                    last = next;
                }
                if t >= 1. {
                    break;
                }
                // Keep the orb timer on an absolute schedule.
                let now = start.elapsed();
                let deadline = frame * ((now.as_nanos() / frame.as_nanos()) as u32 + 1);
                let delay = deadline.saturating_sub(now);
                let due = -((delay.as_nanos() / 100).max(1) as i64);
                unsafe {
                    if !timer.is_null() && SetWaitableTimer(timer, &due, 0, None, null(), 0) != 0 {
                        WaitForSingleObject(timer, 20);
                    } else {
                        std::thread::sleep(delay);
                    }
                }
            }
            if !timer.is_null() {
                unsafe {
                    CloseHandle(timer);
                }
            }
        }
    }
    dock(a, true)
}
#[test]
fn glide_reaches_home_without_overshoot() {
    for (from, to) in [(-1700, 500), (2222, 500), (80, 80)] {
        assert_eq!(glide(from, to, 0.), from);
        assert_eq!(glide(from, to, 1.), to);
        let mut prev = from;
        for i in 1..=100 {
            let next = glide(from, to, i as f64 / 100.);
            assert!((next - to).abs() <= (prev - to).abs());
            prev = next;
        }
    }
}
pub fn dock(a: &A, reset: bool) -> R<()> {
    *DOCK_PATH.lock().unwrap() = None;
    own_motion(hwnd(&mainwin(a)));
    let from_orb = a
        .get_webview_window("orb")
        .is_some_and(|o| unsafe { IsWindowVisible(hwnd(&o)) != 0 });
    COMPACT.store(true, SeqCst);
    DETACHED.store(false, SeqCst);
    let w = mainwin(a);
    if FULLSCREEN.load(SeqCst) {
        w.set_fullscreen(false)?;
        FULLSCREEN.store(false, SeqCst);
    }
    if w.is_always_on_top()? {
        w.set_always_on_top(false)?;
    }
    let r = primary();
    let d = scale(a, POINT { x: 0, y: 0 });
    let cfg = &a.state::<State>().cfg;
    let mut place = cfg
        .placement(None)
        .unwrap_or_else(|_| json!({"locked":true}));
    if reset && place.get("custom").is_some() {
        place.as_object_mut().unwrap().remove("custom");
        cfg.placement(Some(&place))?;
    }
    let x = place["custom"]["x"]
        .as_i64()
        .map_or((r.left + r.right) / 2 - (324. * d) as i32, |v| v as i32);
    let y = place["custom"]["y"]
        .as_i64()
        .map_or(r.bottom - (640. * d) as i32, |v| v as i32);
    let center = POINT {
        x: x.saturating_add((324. * d) as i32),
        y: y.saturating_add((604. * d) as i32),
    };
    let area = monitor(center).rcWork;
    let (x, y) = if center.x < area.left
        || center.x >= area.right
        || center.y < area.top
        || center.y >= area.bottom
    {
        (
            (r.left + r.right) / 2 - (324. * d) as i32,
            r.bottom - (640. * d) as i32,
        )
    } else {
        (x, y)
    };
    let target = tauri::PhysicalPosition::new(x, y);
    if w.outer_position()? != target {
        w.set_position(target)?;
    }
    w.emit(
        "aia:dock-mode",
        if from_orb { "absorbing" } else { "docked" },
    )?;
    // Keep native visibility and the window manager in sync before hit testing.
    if w.is_minimized()? {
        w.unminimize()?;
    }
    if !*VISIBLE.0.lock().unwrap() || !w.is_visible()? {
        show(a, true)?;
    }
    if from_orb {
        retire_orb(a);
    } else if !desktop_host(unsafe { GetForegroundWindow() }) {
        bottom(&w);
    }
    Ok(())
}
pub fn clamp_detached_panel_bounds(p: POINT, r: RECT, d: f64) -> (i32, i32, f64, f64) {
    let axis = |c: i32, min: i32, max: i32, size: f64, offset: f64| {
        let lo = min as f64 + 12. * d;
        let hi = max as f64 - (size + 12.) * d;
        let start = (c as f64 - size * d / 2.).clamp(lo, hi.max(lo));
        let pos = (start - offset * d).round() as i32;
        (pos, (c - pos) as f64 / d - offset)
    };
    let (x, ox) = axis(p.x, r.left, r.right, 452., 98.);
    let (y, oy) = axis(p.y, r.top, r.bottom, 566., 62.);
    (x, y, ox, oy)
}
// All coordinates here are physical. The work area ends above the taskbar.
struct DockSnap {
    screen: RECT,
    work: RECT,
    dpi: f64,
    armed: bool,
    entered: Option<(Instant, POINT)>,
    committed: bool,
}
impl DockSnap {
    fn new(screen: RECT, work: RECT, dpi: f64, capsule: bool) -> Self {
        Self {
            screen,
            work,
            dpi,
            armed: !capsule,
            entered: None,
            committed: false,
        }
    }
    fn is_in_bottom_dock_zone(&self, p: POINT) -> bool {
        let depth = if self.entered.is_some() { 92.0 } else { 72.0 };
        p.x >= self.screen.left
            && p.x < self.screen.right
            && p.y >= self.work.bottom - (depth * self.dpi).round() as i32
            && p.y < self.screen.bottom
    }
    // Do not recapture a drag that has just started on the capsule itself.
    fn update(&mut self, p: POINT, released: bool, now: Instant) -> (POINT, bool) {
        if !self.committed && !self.is_in_bottom_dock_zone(p) {
            self.armed = true;
            self.entered = None;
        }
        if !self.armed || (!self.committed && !self.is_in_bottom_dock_zone(p)) {
            return (p, false);
        }
        let (start, from) = *self.entered.get_or_insert((now, p));
        self.committed |= released;
        let distance = (from.x - (self.work.left + self.work.right) / 2).abs() as f64 / self.dpi;
        let duration = (0.20 + distance * 0.00018).min(0.36);
        let t = (now.duration_since(start).as_secs_f64() / duration).min(1.);
        let blend = glide_progress(t);
        let lerp = |v: i32, target: i32| v + ((target - v) as f64 * blend).round() as i32;
        let target = POINT {
            x: lerp(from.x, (self.work.left + self.work.right) / 2),
            y: lerp(from.y, self.work.bottom - (36. * self.dpi).round() as i32),
        };
        (target, t >= 1.)
    }
}
pub fn open(a: &A, p: POINT) -> R<()> {
    let w = mainwin(a);
    let (x, y, ox, oy) = clamp_detached_panel_bounds(p, monitor(p).rcWork, scale(a, p));
    DETACHED.store(true, SeqCst);
    COMPACT.store(false, SeqCst);
    w.set_position(tauri::PhysicalPosition::new(x, y))?;
    w.set_always_on_top(true)?;
    w.emit(
        "aia:jelly-open",
        json!({"originX":ox,"originY":oy,"detached":true}),
    )?;
    show(a, true)?;
    w.set_focus()?;
    retire_orb(a);
    Ok(())
}
// The first painted main frame takes over from the ball. Keep a fallback
// for a throttled WebView and never retire a newly opened ball.
pub fn finish_handoff(a: &A, docked: bool) {
    if !*VISIBLE.0.lock().unwrap() || DETACHED.load(SeqCst) == docked || PREPARING.load(SeqCst) {
        return;
    }
    if let Some(o) = a.get_webview_window("orb") {
        hide_native(&o);
    }
}
fn retire_orb(a: &A) {
    let app = a.clone();
    let docked = !DETACHED.load(SeqCst);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(650));
        let manager = app.clone();
        let _ = app.run_on_main_thread(move || {
            if DRAG.load(SeqCst) || PREPARING.load(SeqCst) || !*VISIBLE.0.lock().unwrap() {
                return;
            }
            finish_handoff(&manager, docked);
            if docked
                && !DETACHED.load(SeqCst)
                && COMPACT.load(SeqCst)
                && !desktop_host(unsafe { GetForegroundWindow() })
            {
                bottom(&mainwin(&manager));
            }
            if let Some(o) = manager.get_webview_window("orb") {
                if unsafe { IsWindowVisible(hwnd(&o)) == 0 } {
                    let _ = o.destroy();
                }
            }
        });
    });
}
pub async fn prepare_orb(a: &A) -> R<()> {
    PREPARING.store(true, SeqCst);
    if a.get_webview_window("orb").is_none() {
        ORB_READY.store(false, SeqCst);
        if let Err(e) = tool(a, "orb", 84., 84.) {
            PREPARING.store(false, SeqCst);
            return Err(e);
        }
    }
    for _ in 0..80 {
        if ORB_READY.load(SeqCst) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(8)).await;
    }
    Ok(())
}
pub fn reveal(a: &A) -> R<()> {
    if let Some(o) = a
        .get_webview_window("orb")
        .filter(|o| unsafe { IsWindowVisible(hwnd(o)) != 0 })
    {
        open(a, center(&o)?)?
    }
    let w = mainwin(a);
    if w.is_minimized()? {
        w.unminimize()?;
    }
    show(a, true)?;
    w.set_focus()?;
    w.emit("aia:reveal", ())?;
    Ok(())
}
pub fn center(w: &W) -> R<POINT> {
    let pos = w.outer_position()?;
    let size = w.outer_size()?;
    Ok(POINT {
        x: pos.x + size.width as i32 / 2,
        y: pos.y + size.height as i32 / 2,
    })
}
pub fn memory_mode(w: &W, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let _ = w.with_webview(move |view| unsafe {
        if let Ok(core) = view
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_19>())
        {
            let level = if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = core.SetMemoryUsageTargetLevel(level);
        }
    });
}
fn orb_pinned(a: &A) -> bool {
    a.state::<State>()
        .cfg
        .load()
        .ok()
        .and_then(|v| v["orbAlwaysOnTop"].as_bool())
        .unwrap_or(true)
}
pub fn tool(a: &A, label: &str, width: f64, height: f64) -> R<W> {
    Ok(tauri::WebviewWindowBuilder::new(
        a,
        label,
        tauri::WebviewUrl::App(format!("{label}.html").into()),
    )
    .additional_browser_args("--disable-features=WebGPU,HardwareMediaKeyHandling,MediaRouter")
    .title("素问")
    .visible(false)
    .transparent(true)
    .decorations(false)
    .shadow(false)
    .resizable(false)
    .focused(false)
    .always_on_top(label != "orb" || orb_pinned(a))
    .skip_taskbar(true)
    .inner_size(width, height)
    .build()?)
}
fn centered_origin(p: POINT, width: u32, height: u32) -> (i32, i32) {
    (p.x - width as i32 / 2, p.y - height as i32 / 2)
}
#[test]
fn orb_keeps_anchor_with_windows_minimum_width() {
    for (width, height) in [(84, 84), (202, 126), (203, 126), (270, 168)] {
        let p = POINT { x: -325, y: 913 };
        let (x, y) = centered_origin(p, width, height);
        assert_eq!((x + width as i32 / 2, y + height as i32 / 2), (p.x, p.y));
    }
}
pub fn orb(a: &A, p: POINT) -> R<W> {
    let o = match a.get_webview_window("orb") {
        Some(o) => o,
        None => tool(a, "orb", 84., 84.)?,
    };
    own_motion(hwnd(&o));
    let pinned = orb_pinned(a);
    if o.is_always_on_top()? != pinned {
        o.set_always_on_top(pinned)?;
    }
    // Windows may enforce a minimum tracking width even for an 84px WebView.
    // Measure the real frame, just as center() and the drag loop do.
    let size = o.outer_size()?;
    let (left, top) = centered_origin(p, size.width, size.height);
    unsafe {
        SetWindowPos(
            hwnd(&o),
            if pinned { HWND_TOPMOST } else { HWND_TOP },
            left,
            top,
            0,
            0,
            SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
    let result = show(a, false);
    PREPARING.store(false, SeqCst);
    result?;
    Ok(o)
}
pub fn drag(a: A, capsule: bool, held: bool) -> R<()> {
    if DRAG.swap(true, SeqCst) {
        if capsule {
            PREPARING.store(false, SeqCst);
        }
        return Ok(());
    }
    let start = cursor();
    let initial = if capsule {
        start
    } else {
        a.get_webview_window("orb")
            .and_then(|ball| center(&ball).ok())
            .unwrap_or(start)
    };
    let mut prev = initial;
    let threshold = scale(&a, start) * if capsule { 8. } else { 5. };
    let mut moved = !held;
    let o = match orb(&a, prev) {
        Ok(o) => o,
        Err(e) => {
            DRAG.store(false, SeqCst);
            return Err(e);
        }
    };
    if capsule {
        let _ = mainwin(&a).emit("aia:dock-mode", "orb-hidden");
    }
    let _ = o.emit("aia-orb:drag-start", ());
    std::thread::spawn(move || unsafe {
        let h = hwnd(&o);
        let home = POINT { x: 0, y: 0 };
        let m = monitor(home);
        let mut snap = DockSnap::new(m.rcMonitor, m.rcWork, scale(&a, home), capsule);
        use windows_sys::Win32::System::Threading::*;
        let timer = CreateWaitableTimerExW(
            null(),
            null(),
            CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
            TIMER_ALL_ACCESS,
        );
        let mut tick = 0;
        loop {
            if IsWindow(h) == 0 {
                DRAG.store(false, SeqCst);
                break;
            }
            let cursor_pos = cursor();
            let released = GetAsyncKeyState(VK_LBUTTON as _) >= 0;
            moved |= ((cursor_pos.x - start.x) as f64).hypot((cursor_pos.y - start.y) as f64)
                >= threshold;
            let target = POINT {
                x: cursor_pos.x + initial.x - start.x,
                y: cursor_pos.y + initial.y - start.y,
            };
            let (p, restore) = if moved {
                snap.update(target, released, Instant::now())
            } else {
                (start, false)
            };
            let near = snap.entered.is_some();
            let mut b = std::mem::zeroed();
            GetWindowRect(h, &mut b);
            SetWindowPos(
                h,
                null_mut(),
                p.x - (b.right - b.left) / 2,
                p.y - (b.bottom - b.top) / 2,
                0,
                0,
                SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER,
            );
            if restore || (released && !near) {
                if !moved && capsule {
                    // A slow click must not re-centre the panel on the star.
                    hide_native(&o);
                    let _ = o.destroy();
                    let _ = show(&a, true);
                    let _ = mainwin(&a).set_focus();
                    let _ = mainwin(&a).emit("aia:expand-in-place", ());
                } else if restore {
                    if dock(&a, true).is_err() {
                        let _ = o.emit("aia-orb:settle", ());
                    }
                } else if capsule {
                    if open(&a, p).is_err() {
                        let _ = dock(&a, true);
                    }
                } else {
                    let _ = o.emit("aia-orb:settle", ());
                }
                DRAG.store(false, SeqCst);
                break;
            }
            if tick % 2 == 0 {
                let _ = o.emit(
                    "aia-orb:velocity",
                    json!({"vx":p.x-prev.x,"vy":p.y-prev.y,"nearDock":near}),
                );
                prev = p
            }
            tick += 1;
            if !timer.is_null() && SetWaitableTimer(timer, &-83333, 0, None, null(), 0) != 0 {
                WaitForSingleObject(timer, 20);
            } else {
                std::thread::sleep(Duration::from_micros(8333))
            }
        }
        if !timer.is_null() {
            CloseHandle(timer);
        }
    });
    Ok(())
}
pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
pub const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
pub fn registry(path: &str, key: &str) -> String {
    unsafe {
        let mut buf = [0u16; 4096];
        let mut len = 8192;
        let mut ty = 0;
        if RegGetValueW(
            HKEY_CURRENT_USER,
            wide(path).as_ptr(),
            wide(key).as_ptr(),
            RRF_RT_ANY,
            &mut ty,
            buf.as_mut_ptr().cast(),
            &mut len,
        ) != 0
        {
            return String::new();
        }
        if ty == REG_DWORD {
            return buf[0].to_string();
        }
        String::from_utf16_lossy(&buf[..len as usize / 2])
            .trim_end_matches('\0')
            .into()
    }
}
pub fn startup(on: bool) -> R<()> {
    unsafe {
        let mut h = null_mut();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            wide(RUN).as_ptr(),
            0,
            KEY_SET_VALUE,
            &mut h,
        ) != 0
        {
            return Err("无法访问启动项".into());
        }
        let v = wide(&format!(
            "\"{}\" --aia-login",
            std::env::current_exe()?.display()
        ));
        let key = wide("Suwen");
        let rc = if on {
            RegSetValueExW(
                h,
                key.as_ptr(),
                0,
                REG_SZ,
                v.as_ptr().cast(),
                (v.len() * 2) as u32,
            )
        } else {
            RegDeleteValueW(h, key.as_ptr())
        };
        RegCloseKey(h);
        if rc != 0 {
            return Err("无法更新启动项".into());
        }
        Ok(())
    }
}
pub fn clipboard(h: HWND, value: Option<&str>) -> R<String> {
    unsafe {
        if OpenClipboard(h) == 0 {
            return Err("剪贴板忙".into());
        }
        struct Close;
        impl Drop for Close {
            fn drop(&mut self) {
                unsafe {
                    CloseClipboard();
                }
            }
        }
        let _close = Close;
        if let Some(v) = value {
            let s = wide(v);
            let mem = GlobalAlloc(GMEM_MOVEABLE, s.len() * 2);
            if mem.is_null() {
                return Err("内存不足".into());
            }
            let p = GlobalLock(mem);
            if p.is_null() {
                GlobalFree(mem);
                return Err("剪贴板写入失败".into());
            }
            std::ptr::copy_nonoverlapping(s.as_ptr(), p.cast(), s.len());
            GlobalUnlock(mem);
            if EmptyClipboard() == 0 || SetClipboardData(13, mem).is_null() {
                GlobalFree(mem);
                return Err("复制失败".into());
            }
            return Ok(String::new());
        }
        let mem = GetClipboardData(13);
        if mem.is_null() {
            return Err("没有文本".into());
        }
        let p = GlobalLock(mem);
        if p.is_null() {
            return Err("无法读取".into());
        }
        let s = std::slice::from_raw_parts(p.cast::<u16>(), GlobalSize(mem) / 2);
        let t = String::from_utf16_lossy(&s[..s.iter().position(|x| *x == 0).unwrap_or(s.len())]);
        GlobalUnlock(mem);
        Ok(t)
    }
}
pub fn external(s: &str) -> R<()> {
    let u = reqwest::Url::parse(s)?;
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some()
    {
        return Err("不允许的链接".into());
    }
    unsafe {
        windows_sys::Win32::UI::Shell::ShellExecuteW(
            null_mut(),
            wide("open").as_ptr(),
            wide(u.as_str()).as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        );
    }
    Ok(())
}
#[test]
fn geometry() {
    let r = RECT {
        left: -1920,
        top: 0,
        right: 0,
        bottom: 1080,
    };
    let p = POINT { x: -1920, y: 1079 };
    let (x, y, ox, oy) = clamp_detached_panel_bounds(p, r, 1.);
    assert_eq!((x + 98, y + 62), (-1908, 502));
    assert_eq!((ox, oy), (-12., 577.));
}

#[test]
fn bottom_snap() {
    let screen = RECT {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1080,
    };
    let work = RECT {
        bottom: 1020,
        ..screen
    };
    let mut snap = DockSnap::new(screen, work, 1.5, false);
    let start = Instant::now();
    let edge = POINT { x: 1, y: 1079 };
    let away = POINT { x: 100, y: 800 };
    assert!(snap.is_in_bottom_dock_zone(POINT { x: 1919, y: 912 }));
    assert!(!snap.is_in_bottom_dock_zone(POINT { x: -1, y: 1020 }));
    assert!(!snap.is_in_bottom_dock_zone(POINT { x: 1920, y: 1020 }));
    assert!(!snap.is_in_bottom_dock_zone(POINT { x: 900, y: 1080 }));
    assert!(!snap.update(edge, false, start).1);
    let (mid, done) = snap.update(edge, false, start + Duration::from_millis(90));
    assert!(!done && mid.x > edge.x && mid.x < 960);
    assert!(
        !snap
            .update(away, false, start + Duration::from_millis(100))
            .1
    );
    assert!(snap.entered.is_none());
    for released in [true, false] {
        let mut snap = DockSnap::new(screen, work, 1.5, false);
        snap.update(edge, released, start);
        let (p, done) = snap.update(
            if released { away } else { edge },
            released,
            start + Duration::from_millis(365),
        );
        assert!(done);
        assert_eq!((p.x, p.y), (960, 966));
    }
    // A fast release followed by pointer movement must not reverse the glide.
    for x in [1, 640, 1310, 1919] {
        let mut snap = DockSnap::new(screen, work, 1.5, false);
        snap.update(POINT { x, y: 1079 }, true, start);
        let mut distance = (x - 960).abs();
        for ms in (8..=368).step_by(8) {
            let (q, done) = snap.update(away, false, start + Duration::from_millis(ms));
            assert!((q.x - 960).abs() <= distance);
            distance = (q.x - 960).abs();
            if done {
                assert_eq!((q.x, q.y), (960, 966));
                break;
            }
        }
        assert_eq!(distance, 0);
    }
    let mut fresh = DockSnap::new(screen, work, 1.5, true);
    fresh.update(edge, false, start);
    assert!(fresh.entered.is_none());
    fresh.update(away, false, start);
    fresh.update(edge, false, start);
    assert!(fresh.entered.is_some());
}
