use crate::{win_native::*, *};
const LABEL: &str = "selectionPill";
pub fn trigger(a: A) -> R<()> {
    if a.get_webview_window(LABEL).is_some() {
        return Ok(());
    }
    let h = hwnd(&mainwin(&a));
    let p = cursor();
    let text = unsafe {
        let mut pid = 0;
        let fg = GetForegroundWindow();
        GetWindowThreadProcessId(fg, &mut pid);
        if pid == std::process::id() || pid == 0 {
            return Ok(());
        }
        let old = clipboard(h, None).ok();
        let seq = GetClipboardSequenceNumber();
        let mut keys = Vec::new();
        for (key, up) in [
            (VK_SHIFT, true),
            (VK_MENU, true),
            (VK_CONTROL, true),
            (VK_CONTROL, false),
            (VK_C, false),
            (VK_C, true),
            (VK_CONTROL, true),
        ] {
            let mut input: INPUT = std::mem::zeroed();
            input.r#type = INPUT_KEYBOARD;
            input.Anonymous.ki.wVk = key;
            input.Anonymous.ki.dwFlags = if up { KEYEVENTF_KEYUP } else { 0 };
            keys.push(input)
        }
        if fg != GetForegroundWindow() {
            return Ok(());
        }
        SendInput(keys.len() as _, keys.as_ptr(), size_of::<INPUT>() as _);
        let mut result = String::new();
        for _ in 0..18 {
            std::thread::sleep(Duration::from_millis(10));
            if seq != GetClipboardSequenceNumber() {
                if let Ok(v) = clipboard(h, None) {
                    result = v;
                    break;
                }
            }
        }
        if !result.is_empty() {
            if let Some(v) = old {
                let _ = clipboard(h, Some(&v));
            }
        }
        result
    };
    if text.trim().is_empty() || text.chars().count() > 100000 {
        return Ok(());
    }
    let c = a.state::<State>().cfg.load()?;
    let actions = &c["selectionActions"];
    let width = (actions.as_array().map_or(4, Vec::len) * 103).clamp(240, 460) as f64;
    let d = scale(&a, p);
    let r = monitor(p).rcWork;
    let x = (p.x - (width * d / 2.) as i32)
        .max(r.left)
        .min(r.right - (width * d) as i32);
    let y = (p.y - (72. * d) as i32)
        .max(r.top)
        .min(r.bottom - (64. * d) as i32);
    *a.state::<State>().pill.lock().unwrap() =
        json!({"text":text,"actions":actions,"theme":c["theme"]});
    let w = tool(&a, LABEL, width, 64.)?;
    w.set_position(tauri::PhysicalPosition::new(x, y))?;
    w.show()?;
    w.set_focus()?;
    Ok(())
}
pub fn choose(a: &A, w: &W, k: &str) -> R<()> {
    let data = a.state::<State>().pill.lock().unwrap().take();
    w.destroy()?;
    if let Some(item) = data["actions"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|v| v["id"] == k)
    {
        reveal(a)?;
        mainwin(a).emit("aia:selection",json!({"text":data["text"],"action":item["kind"],"label":item["label"],"prompt":item["prompt"],"autoSend":item["autoSend"]}))?
    }
    Ok(())
}
