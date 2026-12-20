use crate::{crypto::*, types::*};
pub struct ConfigStore(pub PathBuf);
pub fn official(base: &str) -> bool {
    matches!(
        base.trim_end_matches('/'),
        "https://api.deepseek.com" | "https://api.deepseek.com/v1"
    )
}
pub fn active(c: &V) -> &V {
    let a = c["profiles"].as_array().unwrap();
    a.iter()
        .find(|p| p["id"] == c["activeProfileId"])
        .unwrap_or(&a[0])
}
pub fn normalize(s: &str) -> &str {
    let base = s.trim().trim_end_matches('/');
    ["/chat/completions", "/models", "/messages"]
        .into_iter()
        .find_map(|k| base.strip_suffix(k))
        .unwrap_or(base)
}
fn favorites(p: &mut V) {
    let mut list = Vec::new();
    for x in
        std::iter::once(&p["model"]).chain(p["favoriteModels"].as_array().into_iter().flatten())
    {
        let model = st(x).trim();
        if !model.is_empty() && !list.contains(&model) {
            list.push(model)
        }
        if list.len() == 16 {
            break;
        }
    }
    p["favoriteModels"] = json!(list)
}
fn sanitize_actions(c: &mut V) {
    let mut result = vec![];
    for mut a in c["selectionActions"]
        .as_array()
        .into_iter()
        .flatten()
        .take(8)
        .cloned()
    {
        if !a.is_object() {
            continue;
        }
        for (k, max) in [("id", 48), ("label", 24), ("prompt", 2000)] {
            a[k] = json!(st(&a[k]).trim().chars().take(max).collect::<String>())
        }
        if a["id"] == "" {
            a["id"] = json!(id())
        }
        if a["label"] == "" {
            if a["id"] == "translate" {
                a["label"] = json!("翻译")
            } else {
                continue;
            }
        }
        if !matches!(st(&a["kind"]), "ask" | "explain" | "translate" | "custom") {
            a["kind"] = json!("custom")
        }
        if a["id"] == "translate" || a["kind"] == "custom" && a["label"] == "翻译" {
            a["kind"] = json!("translate")
        }
        a["autoSend"] = json!(yes(&a["autoSend"]));
        result.push(a)
    }
    c["selectionActions"] = if result.is_empty() {
        serde_json::from_str::<V>(include_str!("../defaults.json")).unwrap()["selectionActions"]
            .clone()
    } else {
        json!(result)
    };
}
impl ConfigStore {
    pub fn load(&self) -> R {
        let path = self.0.join("config-v2.json");
        let mut c: V = serde_json::from_str(include_str!("../defaults.json"))?;
        if path.try_exists()? {
            let raw = read(&path)?;
            if raw["version"] != 2 || raw["profiles"].as_array().is_none_or(|v| v.is_empty()) {
                return Err("配置格式异常，已停止写入".into());
            }
            c.as_object_mut()
                .unwrap()
                .extend(raw.as_object().unwrap().clone());
        }
        sanitize_actions(&mut c);
        Ok(c)
    }
    pub fn placement(&self, v: Option<&V>) -> R {
        let path = self.0.join("desktop-placement-v2.json");
        if let Some(x) = v {
            atomic(&path, x)?
        }
        if path.exists() {
            read(&path)
        } else {
            Ok(json!({"locked":true}))
        }
    }
    pub fn legacy(&self) -> PathBuf {
        self.0.with_file_name("AIA-Desktop-Trial")
    }
    pub fn handle(&self, op: &str, args: &V) -> R {
        let mut c = self.load()?;
        let a = &args[0];
        for k in ["apiKey", "searchApiKey"] {
            let key = st(&a[k]).trim();
            if key.len() > 1024 || !key.bytes().all(|b| b.is_ascii_graphic()) {
                return Err("API Key 格式不正确。".into());
            }
        }
        let mut profiles = c["profiles"].take();
        let ps = profiles.as_array_mut().unwrap();
        match op {
            "config" => (),
            "save-preferences" => {
                for k in [
                    "theme",
                    "codeTheme",
                    "thinkingLevel",
                    "translateStyle",
                    "fastTranslateRef",
                    "orbAlwaysOnTop",
                    "reducedMotionOverride",
                    "selectionActions",
                ] {
                    if !a[k].is_null() {
                        c[k] = a[k].clone()
                    }
                }
            }
            "save-search-key" => {
                if yes(&a["clearSearchKey"]) {
                    c["encryptedSearchKey"] = V::Null
                } else if let Some(key) =
                    a["searchApiKey"].as_str().filter(|k| !k.trim().is_empty())
                {
                    c["encryptedSearchKey"] = json!(encrypt(key.trim())?)
                }
            }
            "save-profile" => {
                let pid = a["id"]
                    .as_str()
                    .filter(|x| !x.is_empty())
                    .map(str::to_owned)
                    .unwrap_or_else(id);
                let base = normalize(st(&a["baseUrl"]));
                crate::ai::validate(base)?;
                if st(&a["name"]).trim().is_empty() {
                    return Err("请填写配置名称".into());
                }
                if !(1..=120).contains(&st(&a["model"]).trim().chars().count()) {
                    return Err("请输入模型名称".into());
                }
                if !ps.iter().any(|p| p["id"] == pid) {
                    ps.push(json!({"id":pid,"favoriteModels":[]}))
                }
                let p = ps.iter_mut().find(|p| p["id"] == pid).unwrap();
                if yes(&a["clearKey"]) {
                    p.as_object_mut().unwrap().remove("encryptedKey");
                } else if !st(&a["apiKey"]).trim().is_empty() {
                    p["encryptedKey"] = json!(encrypt(st(&a["apiKey"]).trim())?)
                } else if p["baseUrl"] != base && p["encryptedKey"].is_string() {
                    return Err("更改地址时请重新输入 API Key".into());
                }
                for k in [
                    "name",
                    "protocol",
                    "model",
                    "supportsImages",
                    "supportsThinking",
                    "favoriteModels",
                ] {
                    if !a[k].is_null() {
                        p[k] = a[k].clone()
                    }
                }
                p["baseUrl"] = json!(base);
                p["model"] = json!(st(&a["model"]).trim());
                p["name"] = json!(st(&a["name"]).trim().chars().take(48).collect::<String>());
                favorites(p);
                c["activeProfileId"] = json!(pid)
            }
            "select-profile" => {
                let p = ps
                    .iter_mut()
                    .find(|p| p["id"] == *a)
                    .ok_or("未找到模型配置")?;
                if !st(&args[1]).is_empty() {
                    p["model"] = json!(st(&args[1]).trim());
                    favorites(p)
                }
                c["activeProfileId"] = a.clone()
            }
            "delete-profile" => {
                if ps.len() == 1 {
                    return Err("至少保留一个模型配置".into());
                }
                ps.retain(|p| p["id"] != *a);
                if c["activeProfileId"] == *a {
                    c["activeProfileId"] = ps[0]["id"].clone()
                }
            }
            _ => return Err("未知配置操作".into()),
        }
        c["profiles"] = profiles;
        sanitize_actions(&mut c);
        if op != "config" {
            atomic(&self.0.join("config-v2.json"), &c)?
        }
        let separate = !st(&c["encryptedSearchKey"]).is_empty();
        let p = active(&c);
        c["hasSearchKey"] =
            json!(separate || official(st(&p["baseUrl"])) && !st(&p["encryptedKey"]).is_empty());
        c["hasSeparateSearchKey"] = json!(separate);
        c["hasLegacyTrialData"] = json!(self.legacy().exists());
        c.as_object_mut().unwrap().remove("encryptedSearchKey");
        for p in c["profiles"].as_array_mut().unwrap() {
            p["hasKey"] = json!(!st(&p["encryptedKey"]).is_empty());
            p.as_object_mut().unwrap().remove("encryptedKey");
        }
        Ok(c)
    }
}
#[test]
fn migration() -> R<()> {
    let c = ConfigStore(std::env::current_dir()?.join(id()));
    fs::create_dir(&c.0)?;
    assert_eq!(c.load()?["orbAlwaysOnTop"], true);
    c.handle("save-preferences", &json!([{"orbAlwaysOnTop":false}]))?;
    assert_eq!(c.load()?["orbAlwaysOnTop"], false);
    c.handle("save-preferences",&json!([{"selectionActions":[{"id":"translate","kind":"custom"}],"translateStyle":"academic","fastTranslateRef":true}]))?;
    let v = c.load()?;
    assert_eq!(v["selectionActions"][0]["kind"], "translate");
    assert_eq!(v["translateStyle"], "academic");
    assert!(yes(&v["fastTranslateRef"]));
    fs::remove_dir_all(c.0)?;
    Ok(())
}

impl ConfigStore {
    pub fn import(&self, db: &mut crate::session_store::SessionStore) -> R {
        let old = self.legacy();
        let mut imported = 0;
        let mut skipped = 0;
        let mut provider = false;
        let mut search = false;
        let mut placement = false;
        for file in fs::read_dir(old.join("sessions"))
            .into_iter()
            .flatten()
            .flatten()
        {
            let name = file.file_name();
            let Some(k) = name.to_str().and_then(|s| s.strip_suffix(".data.json")) else {
                continue;
            };
            if let Ok(v) = read(&file.path()) {
                if v["id"] == k && v["messages"].is_array() && db.load(k).is_ok_and(|x| x.is_null())
                {
                    db.save(&v)?;
                    imported += 1;
                    continue;
                }
            }
            skipped += 1
        }
        if let Ok(p) = read(&old.join("provider.json")) {
            let base = st(&p["baseUrl"]);
            crate::ai::validate(base)?;
            let mut c = self.load()?;
            if !c["profiles"]
                .as_array()
                .unwrap()
                .iter()
                .any(|x| x["id"] == "legacy-trial-imported")
            {
                let mut profile = json!({"id":"legacy-trial-imported","name":"试用版配置","protocol":"openai","baseUrl":base,"model":p["model"].as_str().unwrap_or("deepseek-chat"),"supportsImages":yes(&p["images"]),"supportsThinking":official(base),"favoriteModels":[]});
                for key in ["encryptedKey", "encryptedSearchKey"] {
                    if !st(&p[key]).is_empty() {
                        let cipher = json!(encrypt(&decrypt(&old, st(&p[key]))?)?);
                        if key == "encryptedKey" {
                            profile[key] = cipher
                        } else if st(&c[key]).is_empty() {
                            c[key] = cipher;
                            search = true
                        }
                    }
                }
                c["profiles"].as_array_mut().unwrap().push(profile);
                atomic(&self.0.join("config-v2.json"), &c)?;
                provider = true
            }
        }
        if !self.0.join("desktop-placement-v2.json").exists() {
            if let Ok(v) = read(&old.join("desktop-placement-v2.json")) {
                self.placement(Some(&v))?;
                placement = true
            }
        }
        Ok(
            json!({"importedSessions":imported,"skippedSessions":skipped,"importedProvider":provider,"importedSearchKey":search,"importedPlacement":placement}),
        )
    }
}
