use crate::types::*;
use std::collections::HashMap;
#[derive(Default)]
pub struct SessionStore {
    pub dir: PathBuf,
    pub(crate) index: Option<HashMap<String, (V, String)>>,
    pub(crate) trash: HashMap<String, (String, u64)>,
}
pub fn summary(s: &V) -> V {
    let mut v = json!({});
    for k in ["id", "title", "kind", "pinned", "updatedAt"] {
        if !s[k].is_null() {
            v[k] = s[k].clone()
        }
    }
    v
}
pub fn replay_branch(s: &mut V, i: &V) -> R<()> {
    let m = s["messages"].as_array_mut().ok_or("对话格式无效")?;
    let last = m.last().ok_or("没有历史消息")?;
    let reply = last["role"] == "assistant";
    match st(&i["action"]) {
        "edit" => {
            let n = m
                .iter()
                .position(|x| x["id"] == i["messageId"] && x["role"] == "user")
                .ok_or("找不到要编辑的消息")?;
            let t = st(&i["text"]).trim();
            if t.chars().count() > 100000
                || t.is_empty()
                    && m[n]["images"][0].is_null()
                    && m[n]["selection"]["action"] != "explain"
            {
                return Err("编辑内容无效".into());
            }
            m.truncate(n + 1);
            m[n]["text"] = json!(t)
        }
        "regenerate" if reply && last["status"] != "error" => {
            m.pop();
        }
        "retry" if !reply || last["status"] == "error" || last["status"] == "stopped" => {
            if reply {
                m.pop();
            }
        }
        _ => return Err("这条回复当前不能执行此操作".into()),
    }
    let u = m
        .last_mut()
        .filter(|u| u["role"] == "user")
        .ok_or("没有用户消息")?;
    if i["translateStyle"].is_string() {
        u["translateStyle"] = i["translateStyle"].clone()
    }
    Ok(())
}
impl SessionStore {
    fn path(&self, k: &str) -> R<PathBuf> {
        uuid::Uuid::parse_str(k)?;
        Ok(self.dir.join(format!("{k}.data.json")))
    }
    pub fn load(&self, k: &str) -> R {
        let p = self.path(k)?;
        if !p.try_exists()? {
            return Ok(V::Null);
        }
        let v = read(&p)?;
        if v["id"] != k || !v["messages"].is_array() {
            return Err("对话格式无效".into());
        }
        Ok(v)
    }
    pub fn save(&mut self, v: &V) -> R {
        let k = st(&v["id"]);
        atomic(&self.path(k)?, v)?;
        let meta = summary(v);
        let _ = atomic(&self.dir.join(format!("{k}.meta.json")), &meta);
        self.release_cache();
        Ok(meta)
    }
    pub fn release_cache(&mut self) {
        self.index = None
    }
    pub fn handle(&mut self, op: &str, args: &V) -> R {
        let k = st(&args[0]);
        let b = &args[1];
        if op == "list" {
            if self.index.is_none() {
                let mut idx = HashMap::new();
                for f in fs::read_dir(&self.dir)?.flatten() {
                    let n = f.file_name();
                    let Some(key) = n.to_str().and_then(|s| s.strip_suffix(".data.json")) else {
                        continue;
                    };
                    if let Ok(v) = self.load(key) {
                        let mut t = vec![st(&v["title"])];
                        for m in v["messages"].as_array().into_iter().flatten() {
                            t.extend([st(&m["text"]), st(&m["selection"]["text"])]);
                            for img in m["images"].as_array().into_iter().flatten() {
                                t.push(st(&img["name"]))
                            }
                        }
                        idx.insert(key.to_owned(), (summary(&v), t.join("\n").to_lowercase()));
                    }
                }
                self.index = Some(idx)
            }
            let q = k.trim().to_lowercase();
            let mut list: Vec<_> = self
                .index
                .as_ref()
                .unwrap()
                .values()
                .filter(|(_, t)| t.contains(&q))
                .map(|(s, _)| s)
                .collect();
            list.sort_by(|a, b| st(&a["id"]).cmp(st(&b["id"])));
            list.sort_by_key(|s| std::cmp::Reverse((yes(&s["pinned"]), s["updatedAt"].as_u64())));
            return Ok(json!(list));
        }
        if op == "undo-remove" {
            let Some((orig, exp)) = self.trash.get(k) else {
                return Ok(V::Null);
            };
            let dest = self.path(orig)?;
            if now() >= *exp || dest.exists() {
                return Ok(V::Null);
            }
            let f = self.dir.join(format!("{orig}.{k}.trash.json"));
            let v = read(&f)?;
            fs::rename(f, dest)?;
            self.trash.remove(k);
            return self.save(&v);
        }
        let mut v = self.load(k)?;
        if op == "load" || v.is_null() {
            return Ok(v);
        }
        match op {
            "remove" => {
                let token = id();
                let exp = now() + 10000;
                let f = self.dir.join(format!("{k}.{token}.trash.json"));
                fs::rename(self.path(k)?, &f)?;
                let _ = fs::remove_file(self.dir.join(format!("{k}.meta.json")));
                self.release_cache();
                self.trash.retain(|_, (_, t)| *t > now());
                self.trash.insert(token.clone(), (k.to_owned(), exp));
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(10));
                    let _ = fs::remove_file(f);
                });
                return Ok(json!({"token":token,"expiresAt":exp}));
            }
            "rename" if !st(b).trim().is_empty() => {
                let t = st(b).split_whitespace().collect::<Vec<_>>().join(" ");
                if t.chars().count() > 120 {
                    return Err("请输入 1 到 120 个字符的标题。".into());
                }
                v["title"] = json!(t)
            }
            "pin" => v["pinned"] = json!(yes(b)),
            _ => return Err("无效的对话操作".into()),
        }
        self.save(&v)
    }
}
#[test]
fn history() -> R<()> {
    let mut db = SessionStore {
        dir: std::env::current_dir()?.join(id()),
        ..Default::default()
    };
    fs::create_dir(&db.dir)?;
    let k = id();
    let mut v = json!({"id":k,"title":"标题","messages":[{"role":"user","selection":{"text":"中文"},"images":[{"name":"pic.png"}]},{"role":"assistant","text":"回复"}]});
    db.save(&v)?;
    for q in ["中文", "回复", "PIC", "标题"] {
        assert_eq!(db.handle("list", &json!([q]))?[0]["id"], k)
    }
    db.handle("pin", &json!([k, true]))?;
    db.handle("rename", &json!([k, "新标题"]))?;
    let removed = db.handle("remove", &json!([k]))?;
    assert!(db.load(&k)?.is_null());
    assert!(removed["expiresAt"].as_u64().unwrap() > now() + 9500);
    assert_eq!(
        db.handle("undo-remove", &json!([removed["token"]]))?["title"],
        "新标题"
    );
    assert!(yes(&db.load(&k)?["pinned"]));
    replay_branch(
        &mut v,
        &json!({"action":"regenerate","translateStyle":"academic"}),
    )?;
    assert_eq!(v["messages"][0]["translateStyle"], "academic");
    fs::remove_dir_all(db.dir)?;
    Ok(())
}
