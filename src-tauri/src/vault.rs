use std::path::PathBuf;

use secrecy::{ExposeSecret, SecretString};
use zis_model::{ApiError, ApiResult, TokenStorage};

const SERVICE: &str = "dev.theholyonez.zissuesweep";

pub struct Vault {
    dir: PathBuf,
}

impl Vault {
    pub fn new(data_dir: PathBuf) -> Self {
        Vault { dir: data_dir.join("secrets") }
    }

    fn file(&self, secret_ref: &str) -> PathBuf {
        let safe: String =
            secret_ref.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
        self.dir.join(format!("{safe}.token"))
    }

    pub fn save(&self, secret_ref: &str, token: &SecretString) -> ApiResult<TokenStorage> {
        if let Ok(entry) = keyring::Entry::new(SERVICE, secret_ref)
            && entry.set_password(token.expose_secret()).is_ok()
            && entry.get_password().ok().as_deref() == Some(token.expose_secret())
        {
            let _ = std::fs::remove_file(self.file(secret_ref));
            return Ok(TokenStorage::Keychain);
        }
        self.write_file(secret_ref, token)?;
        Ok(TokenStorage::File)
    }

    pub fn load(&self, secret_ref: &str, storage: TokenStorage) -> Option<SecretString> {
        if storage == TokenStorage::Keychain
            && let Ok(entry) = keyring::Entry::new(SERVICE, secret_ref)
            && let Ok(pw) = entry.get_password()
        {
            return Some(SecretString::from(pw));
        }
        self.read_file(secret_ref).or_else(|| {
            keyring::Entry::new(SERVICE, secret_ref).ok()?.get_password().ok().map(SecretString::from)
        })
    }

    pub fn delete(&self, secret_ref: &str) {
        if let Ok(entry) = keyring::Entry::new(SERVICE, secret_ref) {
            let _ = entry.delete_credential();
        }
        let _ = std::fs::remove_file(self.file(secret_ref));
    }

    fn write_file(&self, secret_ref: &str, token: &SecretString) -> ApiResult<()> {
        std::fs::create_dir_all(&self.dir)
            .map_err(|e| ApiError::other(format!("Couldn't save the token: {e}")))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&self.dir, std::fs::Permissions::from_mode(0o700));
        }
        let bytes = protect(token.expose_secret().as_bytes())?;
        let path = self.file(secret_ref);
        #[cfg(unix)]
        {
            use std::{io::Write, os::unix::fs::OpenOptionsExt};
            let mut f = std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&path)
                .map_err(|e| ApiError::other(format!("Couldn't save the token: {e}")))?;
            f.write_all(&bytes).map_err(|e| ApiError::other(e.to_string()))?;
        }
        #[cfg(not(unix))]
        std::fs::write(&path, &bytes)
            .map_err(|e| ApiError::other(format!("Couldn't save the token: {e}")))?;
        Ok(())
    }

    fn read_file(&self, secret_ref: &str) -> Option<SecretString> {
        let bytes = std::fs::read(self.file(secret_ref)).ok()?;
        let plain = unprotect(&bytes)?;
        String::from_utf8(plain).ok().map(|s| SecretString::from(s.trim().to_string()))
    }
}

#[cfg(not(windows))]
fn protect(data: &[u8]) -> ApiResult<Vec<u8>> {
    Ok(data.to_vec())
}

#[cfg(not(windows))]
fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
    Some(data.to_vec())
}

#[cfg(windows)]
fn protect(data: &[u8]) -> ApiResult<Vec<u8>> {
    use windows::{
        Win32::{
            Foundation::{HLOCAL, LocalFree},
            Security::Cryptography::{CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData},
        },
        core::PCWSTR,
    };
    unsafe {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB::default();
        CryptProtectData(&input, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            .map_err(|e| ApiError::other(format!("Couldn't encrypt the token: {e}")))?;
        let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as _)));
        Ok(out)
    }
}

#[cfg(windows)]
fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows::Win32::{
        Foundation::{HLOCAL, LocalFree},
        Security::Cryptography::{CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptUnprotectData},
    };
    unsafe {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB::default();
        CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
        let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as _)));
        Some(out)
    }
}
