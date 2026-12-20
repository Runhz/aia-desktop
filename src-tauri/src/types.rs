use serde::Deserialize;
pub use serde_json::{json, Value as V};
pub use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};
pub type R<T = V> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub fn now() -> u64 {
    std::time::UNIX_EPOCH.elapsed().unwrap().as_millis() as u64
}
pub fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn st(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
pub fn yes(v: &V) -> bool {
    v == true
}
pub fn read(p: &Path) -> R {
    Ok(serde_json::from_slice(&fs::read(p)?)?)
}
pub fn atomic(p: &Path, v: &V) -> R<()> {
    use std::io::Write;
    let tmp = p.with_extension(id());
    let mut file = fs::File::create_new(&tmp)?;
    file.write_all(&serde_json::to_vec(v)?)?;
    file.sync_all()?;
    drop(file);
    fs::rename(tmp, p)?;
    Ok(())
}
#[derive(Deserialize, Clone, Copy, Default)]
#[serde(rename_all = "camelCase")]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct HitRectPayload {
    pub rect: Rect,
    #[serde(default)]
    pub duration: u64,
    pub toast: Option<Rect>,
}
#[derive(Deserialize)]
pub struct Anchor {
    pub x: f64,
    pub y: f64,
}

#[derive(Default)]
pub struct HitTransition {
    target: HitRectPayload,
}
impl HitTransition {
    pub fn update(&mut self, next: HitRectPayload) {
        self.target = next;
    }
    // The OS clip also clips rendered pixels. Keep the whole moving panel
    // available until the WebView reports its settled bounds.
    pub fn current(&self) -> HitRectPayload {
        let mut hit = self.target.clone();
        if hit.duration > 0 {
            hit.rect = Rect {
                x: 98.,
                y: 62.,
                width: 452.,
                height: 566.,
            };
        }
        hit
    }
}
pub fn glide_progress(t: f64) -> f64 {
    t * t * (3. - 2. * t)
}
#[test]
fn moving_panel_is_not_clipped_by_the_final_capsule() {
    let mut hit = HitTransition::default();
    let mut target = HitRectPayload {
        rect: Rect {
            x: 142.,
            y: 580.,
            width: 364.,
            height: 48.,
        },
        duration: 330,
        ..Default::default()
    };
    hit.update(target.clone());
    assert_eq!(hit.current().rect.y, 62.);
    target.duration = 0;
    hit.update(target);
    assert_eq!(hit.current().rect.y, 580.);
}
