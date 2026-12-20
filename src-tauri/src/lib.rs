mod ai;
mod config_store;
mod crypto;
mod screenshot;
mod selection;
mod session_store;
mod types;
mod win_native;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    AppHandle as A, Emitter, Manager, WebviewWindow as W,
};
use tokio_util::sync::CancellationToken;
use types::*;
use win_native as win;
struct State {
    cfg: config_store::ConfigStore,
    db: Mutex<session_store::SessionStore>,
    hit: Mutex<HitTransition>,
    pill: Mutex<V>,
    frame: Mutex<Option<image::DynamicImage>>,
    run: Mutex<Option<(String, CancellationToken)>>,
    write: Mutex<()>,
}
fn mainwin(a: &A) -> W {
    a.get_webview_window("main").unwrap()
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
#[tauri::command]
fn update_hit_rect(app: A, payload: HitRectPayload) {
    app.state::<State>().hit.lock().unwrap().update(payload)
}
#[tauri::command]
async fn begin_orb_drag(app: A, source: String, held: Option<bool>) -> Result<(), String> {
    if source == "capsule" {
        win::prepare_orb(&app).await.map_err(err)?;
    }
    win::drag(app, source == "capsule", held.unwrap_or(false)).map_err(err)
}
#[tauri::command]
async fn orb_click_open(app: A, window: W) -> Result<(), String> {
    win::open(&app, win::center(&window).map_err(err)?).map_err(err)
}
#[tauri::command]
fn dock_frame(app: A, window: W, progress: f64) -> Result<bool, String> {
    win::dock_frame(&app, &window, progress).map_err(err)
}
#[tauri::command]
async fn dock_to_bottom(app: A, window: W) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        win::return_to_dock(&app, &window, false).map_err(err)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn start_header_drag(window: W, app: A) -> Result<(), String> {
    if win::FULLSCREEN.load(std::sync::atomic::Ordering::SeqCst) {
        return Ok(());
    }
    if win::DETACHED.load(std::sync::atomic::Ordering::SeqCst)
        || !yes(&app.state::<State>().cfg.placement(None).map_err(err)?["locked"])
    {
        window.start_dragging().map_err(err)?
    }
    Ok(())
}
#[tauri::command]
async fn collapse_to_orb(app: A, window: W, anchor: Anchor) -> Result<(), String> {
    let p = window.outer_position().map_err(err)?;
    let d = window.scale_factor().map_err(err)?;
    let o = win::orb(
        &app,
        win::POINT {
            x: p.x + (anchor.x * d).round() as i32,
            y: p.y + (anchor.y * d).round() as i32,
        },
    )
    .map_err(err)?;
    o.emit("aia-orb:settle", ()).map_err(err)
}
fn item(a: &A, k: &str, t: &str) -> tauri::Result<MenuItem<tauri::Wry>> {
    MenuItem::with_id(a, k, t, true, None::<&str>)
}
#[tauri::command]
fn show_orb_menu(app: A, window: W) -> tauri::Result<()> {
    let m = Menu::with_items(
        &app,
        &[
            &item(&app, "open", "展开 素问")?,
            &item(&app, "dock", "归位到底部胶囊")?,
            &item(&app, "quit", "退出 素问")?,
        ],
    )?;
    window.popup_menu(&m)
}
#[tauri::command]
async fn dispatch(app: A, window: W, channel: String, args: V) -> Result<V, String> {
    handle(&app, &window, &channel, &args).await.map_err(err)
}
async fn handle(a: &A, w: &W, channel: &str, args: &V) -> R {
    let state = a.state::<State>();
    let i = &args[0];
    let op = channel.strip_prefix("aia:").unwrap_or(channel);
    match (w.label(), op) {
        ("selectionPill", "ready") => {
            w.emit("aia-pill:init", state.pill.lock().unwrap().clone())?
        }
        ("selectionPill", "aia-pill:choose" | "aia-pill:dismiss") => {
            selection::choose(a, w, st(i))?
        }
        ("screenshotOverlay", "ready") => screenshot::ready(a, w)?,
        ("screenshotOverlay", "aia-capture:commit" | "aia-capture:cancel") => {
            screenshot::commit(a, w, i)?
        }
        ("main", "memory-mode") => {
            let low = yes(i);
            if !low
                || (!win::DETACHED.load(std::sync::atomic::Ordering::SeqCst)
                    && *win::VISIBLE.0.lock().unwrap()
                    && state.run.lock().unwrap().is_none())
            {
                if low {
                    state.db.lock().unwrap().release_cache();
                }
                win::memory_mode(w, low);
            }
        }
        ("orb", "orb-ready") => win::ORB_READY.store(true, std::sync::atomic::Ordering::SeqCst),
        ("main", "prepare-orb") => win::prepare_orb(a).await?,
        ("main", "finish-handoff") => win::finish_handoff(a, st(i) == "absorbing"),
        ("orb", "config") => return state.cfg.handle(op, args),
        ("main", _) => match op {
            "prepare-cover" => return Ok(json!(win::cover_panel(w, yes(i)).await)),
            "release-cover" => win::release_cover(),
            "screen-origin" => {
                let pos = w.outer_position()?;
                let m = w.current_monitor()?.ok_or("找不到当前显示器")?;
                let d = w.scale_factor()?;
                return Ok(json!({
                    "x": (pos.x - m.position().x) as f64 / d,
                    "y": (pos.y - m.position().y) as f64 / d
                }));
            }
            "window-mode" => {
                let full = st(i) == "wide";
                if full != win::FULLSCREEN.load(std::sync::atomic::Ordering::SeqCst) {
                    win::FULLSCREEN.store(true, std::sync::atomic::Ordering::SeqCst);
                    let result = w.set_fullscreen(full);
                    win::FULLSCREEN.store(
                        if result.is_ok() { full } else { !full },
                        std::sync::atomic::Ordering::SeqCst,
                    );
                    result?;
                    tokio::time::sleep(Duration::from_millis(48)).await;
                    let handle = win::hwnd(w) as usize;
                    w.with_webview(move |view| unsafe {
                        let mut r = std::mem::zeroed();
                        if win::GetClientRect(handle as win::HWND, &mut r) != 0 {
                            let mut bounds = Default::default();
                            let controller = view.controller();
                            if controller.Bounds(&mut bounds).is_ok()
                                && (bounds.right != r.right || bounds.bottom != r.bottom)
                            {
                                bounds.right = r.right;
                                bounds.bottom = r.bottom;
                                let _ = controller.SetBounds(bounds);
                            }
                        }
                    })?;
                }
                w.emit("aia:window-state", i)?;
                let compact = matches!(st(i), "preview" | "compact");
                win::COMPACT.store(compact, std::sync::atomic::Ordering::SeqCst);
                if compact && !w.is_always_on_top()? {
                    win::bottom(w)
                }
            }
            "set-always-on-top" => {
                w.set_always_on_top(yes(i))?;
                return Ok(i.clone());
            }
            "list" | "load" | "rename" | "pin" | "remove" | "undo-remove" => {
                if matches!(op, "remove" | "rename" | "pin") && state.run.lock().unwrap().is_some()
                {
                    return Err("请等待生成结束".into());
                }
                return state.db.lock().unwrap().handle(op, args);
            }
            "copy" => {
                win::clipboard(win::hwnd(w), Some(st(i)))?;
            }
            "external" => win::external(st(i))?,
            "send" | "replay" => return ai::start(a, op, i),
            "stop" => {
                if let Some((k, t)) = &*state.run.lock().unwrap() {
                    if i == k {
                        t.cancel()
                    }
                }
            }
            "models" | "test-connection" => {
                return ai::models(&state.cfg, i, op == "test-connection").await
            }
            "warmup" => {
                ai::warmup(&state.cfg).await;
            }
            "confirm-maintenance" => {
                if yes(&args[1]) {
                    state.db.lock().unwrap().release_cache()
                }
            }
            "import-legacy" => {
                let _lock = state.write.lock().unwrap();
                return state.cfg.import(&mut state.db.lock().unwrap());
            }
            _ => {
                let _lock = state.write.lock().unwrap();
                return state.cfg.handle(op, args);
            }
        },
        _ => return Err("无效窗口操作".into()),
    }
    Ok(V::Null)
}
fn task(a: &A, op: &str) {
    let app = a.clone();
    let key = op.to_string();
    std::thread::spawn(move || {
        let result = match key.as_str() {
            "open" => win::reveal(&app),
            "shot" => screenshot::trigger(app.clone()),
            "select" => selection::trigger(app.clone()),
            "dock" => {
                if let Some(orb) = app
                    .get_webview_window("orb")
                    .filter(|o| unsafe { win::IsWindowVisible(win::hwnd(o)) != 0 })
                {
                    let animate = app
                        .state::<State>()
                        .cfg
                        .load()
                        .is_ok_and(|v| !yes(&v["reducedMotionOverride"]));
                    win::return_to_dock(&app, &orb, animate)
                } else {
                    win::dock(&app, true)
                }
            }
            "quit" => {
                app.exit(0);
                Ok(())
            }
            _ => Ok(()),
        };
        if let Err(e) = result {
            eprintln!("{e}")
        }
    });
}
pub fn run() {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|a, _, _| {
            task(a, "open")
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            dispatch,
            begin_orb_drag,
            orb_click_open,
            start_header_drag,
            dock_frame,
            dock_to_bottom,
            collapse_to_orb,
            show_orb_menu,
            update_hit_rect
        ])
        .setup(|app| {
            let a = app.handle();
            let root = PathBuf::from(std::env::var_os("APPDATA").ok_or("APPDATA missing")?)
                .join("AIA-Desktop-Studio");
            let dir = root.join("sessions");
            fs::create_dir_all(&dir)?;
            a.manage(State {
                cfg: config_store::ConfigStore(root),
                db: Mutex::new(session_store::SessionStore {
                    dir,
                    ..Default::default()
                }),
                hit: Default::default(),
                pill: Default::default(),
                frame: Default::default(),
                run: Default::default(),
                write: Default::default(),
            });
            let mut errors = vec![];
            for (key, op) in [
                ("Ctrl+Shift+C", "open"),
                ("Ctrl+Q", "select"),
                ("Alt+S", "shot"),
            ] {
                if a.global_shortcut()
                    .on_shortcut(key, move |a, _, e| {
                        if e.state() == ShortcutState::Pressed {
                            task(a, op)
                        }
                    })
                    .is_err()
                {
                    errors.push(key)
                }
            }
            let login = CheckMenuItem::with_id(
                a,
                "login",
                "开机自启",
                true,
                !win::registry(win::RUN, "Suwen").is_empty(),
                None::<&str>,
            )?;
            let locked = CheckMenuItem::with_id(
                a,
                "lock",
                "锁定当前位置",
                true,
                a.state::<State>()
                    .cfg
                    .placement(None)
                    .is_ok_and(|v| yes(&v["locked"])),
                None::<&str>,
            )?;
            let menu = Menu::with_items(
                a,
                &[
                    &item(a, "open", "打开 素问")?,
                    &item(a, "shot", "截图提问 / 翻译 (Alt+S)")?,
                    &locked,
                    &item(a, "dock", "恢复到底部中央")?,
                    &login,
                ],
            )?;
            if !errors.is_empty() {
                menu.append(&MenuItem::new(
                    a,
                    format!("被占用的快捷键：{}", errors.join("、")),
                    false,
                    None::<&str>,
                )?)?
            }
            menu.append(&item(a, "quit", "退出 素问")?)?;
            app.on_menu_event(move |a, e| match e.id().as_ref() {
                "login" => {
                    let _ = win::startup(login.is_checked().unwrap_or(false));
                }
                "lock" => {
                    let cfg = &a.state::<State>().cfg;
                    if let Ok(mut v) = cfg.placement(None) {
                        v["locked"] = json!(locked.is_checked().unwrap_or(true));
                        let _ = cfg.placement(Some(&v));
                    }
                }
                k => task(a, k),
            });
            tauri::tray::TrayIconBuilder::new()
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/trial-tray.png"
                ))?)
                .tooltip("素问")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|t, e| {
                    if matches!(
                        e,
                        tauri::tray::TrayIconEvent::Click {
                            button: tauri::tray::MouseButton::Left,
                            button_state: tauri::tray::MouseButtonState::Up,
                            ..
                        }
                    ) {
                        task(t.app_handle(), "open")
                    }
                })
                .build(app)?;
            win::hit_loop(a.clone());
            let a = a.clone();
            std::thread::spawn(move || {
                if win::dock(&a, false).is_err() {
                    let _ = win::show(&a, true);
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            let a = w.app_handle();
            match (w.label(), e) {
                ("selectionPill" | "screenshotOverlay", tauri::WindowEvent::Focused(false)) => {
                    let _ = w.destroy();
                }
                ("selectionPill", tauri::WindowEvent::Destroyed) => {
                    a.state::<State>().pill.lock().unwrap().take();
                }
                ("screenshotOverlay", tauri::WindowEvent::Destroyed) => {
                    a.state::<State>().frame.lock().unwrap().take();
                }
                ("main", tauri::WindowEvent::Moved(p)) if win::can_save_position() => {
                    let cfg = &a.state::<State>().cfg;
                    if let Ok(mut v) = cfg.placement(None) {
                        if !yes(&v["locked"]) {
                            v["custom"] = json!({"x":p.x,"y":p.y});
                            let _ = cfg.placement(Some(&v));
                        }
                    }
                }
                _ => (),
            }
        })
        .run(tauri::generate_context!())
        .expect("无法启动素问")
}
