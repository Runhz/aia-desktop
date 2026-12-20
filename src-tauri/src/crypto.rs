use crate::types::*;
use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
pub use base64::{engine::general_purpose::STANDARD as B, Engine};
use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
fn dp(data: &[u8], encrypt: bool) -> R<Vec<u8>> {
    unsafe {
        let input = CRYPT_INTEGER_BLOB {
            cbData: data.len().try_into()?,
            pbData: data.as_ptr().cast_mut(),
        };
        let mut out = std::mem::zeroed();
        let ok = if encrypt {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                1,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                1,
                &mut out,
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(bytes)
    }
}
pub fn encrypt(s: &str) -> R<String> {
    Ok(format!("dpapi:{}", B.encode(dp(s.as_bytes(), true)?)))
}
pub fn decrypt(root: &Path, s: &str) -> R<String> {
    if s.is_empty() {
        return Ok(String::new());
    }
    let b = B.decode(s.strip_prefix("dpapi:").unwrap_or(s))?;
    let result = if !s.starts_with("dpapi:") && b.starts_with(b"v10") {
        if b.len() < 31 {
            return Err("密钥长度错误".into());
        }
        let key = B.decode(st(
            &read(&root.join("Local State"))?["os_crypt"]["encrypted_key"]
        ))?;
        let key = dp(key.strip_prefix(b"DPAPI").ok_or("主密钥格式错误")?, false)?;
        Aes256Gcm::new_from_slice(&key)
            .map_err(|_| "主密钥长度错误")?
            .decrypt(Nonce::from_slice(&b[3..15]), &b[15..])
            .map_err(|_| "密钥验证失败")?
    } else {
        dp(&b, false)?
    };
    Ok(String::from_utf8(result)?)
}
#[test]
fn roundtrip() -> R<()> {
    let dir = std::env::current_dir()?.join(id());
    fs::create_dir(&dir)?;
    assert_eq!(decrypt(&dir, &encrypt("素问")?)?, "素问");
    let key = [7; 32];
    let nonce = [3; 12];
    atomic(
        &dir.join("Local State"),
        &json!({"os_crypt":{"encrypted_key":B.encode([&b"DPAPI"[..],&dp(&key,true)?].concat())}}),
    )?;
    let data = Aes256Gcm::new(&key.into())
        .encrypt(&nonce.into(), b"test".as_ref())
        .unwrap();
    assert_eq!(
        decrypt(&dir, &B.encode([&b"v10"[..], &nonce, &data].concat()))?,
        "test"
    );
    fs::remove_dir_all(dir)?;
    Ok(())
}
