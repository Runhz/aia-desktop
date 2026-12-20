use crate::{
    crypto::{Engine, B},
    win_native::*,
    *,
};
use image::{DynamicImage, ImageFormat, RgbaImage};
pub const LABEL: &str = "screenshotOverlay";
fn capture(r: RECT) -> R<DynamicImage> {
    unsafe {
        let (w, h) = (r.right - r.left, r.bottom - r.top);
        if w <= 0 || h <= 0 {
            return Err("显示器不可用".into());
        }
        let dc = GetDC(null_mut());
        let mem = CreateCompatibleDC(dc);
        let bmp = CreateCompatibleBitmap(dc, w, h);
        let old = SelectObject(mem, bmp);
        let ok = BitBlt(mem, 0, 0, w, h, dc, r.left, r.top, SRCCOPY | CAPTUREBLT);
        SelectObject(mem, old);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as _;
        info.bmiHeader.biWidth = w;
        info.bmiHeader.biHeight = -h;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        let mut bytes = vec![0u8; (w * h * 4) as usize];
        let rows = GetDIBits(
            mem,
            bmp,
            0,
            h as _,
            bytes.as_mut_ptr().cast(),
            &mut info,
            DIB_RGB_COLORS,
        );
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(null_mut(), dc);
        if rows != h || ok == 0 {
            return Err("截图失败".into());
        }
        for p in bytes.chunks_exact_mut(4) {
            p.swap(0, 2);
            p[3] = 255
        }
        Ok(DynamicImage::ImageRgba8(
            RgbaImage::from_raw(w as _, h as _, bytes).unwrap(),
        ))
    }
}
fn encode(img: &DynamicImage, limit: bool) -> R {
    let mut buf = std::io::Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Png)?;
    let mut bytes = buf.into_inner();
    let mut ext = "png";
    if limit && bytes.len() > 4194304 {
        bytes.clear();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, 90)
            .encode_image(&img.to_rgb8())?;
        ext = "jpeg"
    }
    Ok(
        json!({"dataUrl":format!("data:image/{ext};base64,{}",B.encode(bytes)),"mimeType":format!("image/{ext}"),"name":format!("截图.{ext}")}),
    )
}
pub fn trigger(a: A) -> R<()> {
    if a.get_webview_window(LABEL).is_some() {
        return Ok(());
    }
    let p = cursor();
    let r = monitor(p).rcMonitor;
    let d = scale(&a, p);
    let img = capture(r)?;
    let (w, h) = (img.width(), img.height());
    *a.state::<State>().frame.lock().unwrap() = Some(img);
    let overlay = tool(&a, LABEL, w as f64 / d, h as f64 / d)?;
    overlay.set_position(tauri::PhysicalPosition::new(r.left, r.top))?;
    overlay.set_size(tauri::PhysicalSize::new(w, h))?;
    overlay.show()?;
    overlay.set_focus()?;
    Ok(())
}
pub fn ready(a: &A, w: &W) -> R<()> {
    let c = a.state::<State>().cfg.load()?;
    let d = w.scale_factor()?;
    let state = a.state::<State>();
    let guard = state.frame.lock().unwrap();
    let img = guard.as_ref().ok_or("截图已关闭")?;
    let mut v = encode(img, false)?;
    v["width"] = json!(img.width() as f64 / d);
    v["height"] = json!(img.height() as f64 / d);
    v["theme"] = c["theme"].clone();
    drop(guard);
    w.emit("aia-capture:init", v)?;
    Ok(())
}
pub fn commit(a: &A, w: &W, i: &V) -> R<()> {
    let d = w.scale_factor()?;
    let frame = a.state::<State>().frame.lock().unwrap().take();
    w.destroy()?;
    let Some(img) = frame else { return Ok(()) };
    if !matches!(st(&i["action"]), "ask" | "translate") {
        return Ok(());
    }
    let r: Rect = serde_json::from_value(i["rect"].clone())?;
    let axis = |v: f64, len: f64, max: u32| {
        let x = ((v * d).round() as u32).min(max);
        (
            x,
            (((v + len) * d).round() as u32).min(max).saturating_sub(x),
        )
    };
    let (x, b) = axis(r.x, r.width, img.width());
    let (y, h) = axis(r.y, r.height, img.height());
    if b == 0 || h == 0 {
        return Ok(());
    }
    let mut crop = img.crop_imm(x, y, b, h);
    drop(img);
    if b.max(h) > 2048 {
        crop = crop.resize(2048, 2048, image::imageops::FilterType::Triangle)
    }
    let image = encode(&crop, true)?;
    reveal(a)?;
    mainwin(a).emit("aia:capture", json!({"action":i["action"],"image":image}))?;
    Ok(())
}
