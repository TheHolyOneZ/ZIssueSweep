use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;

const SERVICE: &str = "dev.theholyonez.zissuesweep";
const ACCOUNT: &str = "github-token";
const FALLBACK_FILE: &str = "token.secret";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Storage {
    Keychain,
    File,
}

pub struct TokenVault {
    fallback: PathBuf,
}

impl TokenVault {
    pub fn new(data_dir: &Path) -> Self {
        Self { fallback: data_dir.join(FALLBACK_FILE) }
    }

    fn entry() -> Option<keyring::Entry> {
        keyring::Entry::new(SERVICE, ACCOUNT).ok()
    }

    pub fn load(&self) -> Option<(String, Storage)> {
        if let Some(entry) = Self::entry() {
            if let Ok(token) = entry.get_password() {
                if !token.trim().is_empty() {
                    return Some((token, Storage::Keychain));
                }
            }
        }
        std::fs::read_to_string(&self.fallback)
            .ok()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .map(|t| (t, Storage::File))
    }

    pub fn save(&self, token: &str) -> std::io::Result<Storage> {
        if let Some(entry) = Self::entry() {
            if entry.set_password(token).is_ok() && entry.get_password().is_ok_and(|t| t == token) {
                let _ = std::fs::remove_file(&self.fallback);
                return Ok(Storage::Keychain);
            }
        }
        if let Some(parent) = self.fallback.parent() {
            std::fs::create_dir_all(parent)?;
        }
        write_private(&self.fallback, token)?;
        Ok(Storage::File)
    }

    pub fn clear(&self) {
        if let Some(entry) = Self::entry() {
            let _ = entry.delete_credential();
        }
        let _ = std::fs::remove_file(&self.fallback);
    }
}

#[cfg(unix)]
fn write_private(path: &Path, contents: &str) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let mut file =
        std::fs::OpenOptions::new().create(true).write(true).truncate(true).mode(0o600).open(path)?;
    file.write_all(contents.as_bytes())
}

#[cfg(not(unix))]
fn write_private(path: &Path, contents: &str) -> std::io::Result<()> {
    std::fs::write(path, contents)
}

fn gh_command() -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new("gh");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}

pub fn gh_cli_available() -> bool {
    gh_command().arg("--version").output().is_ok_and(|o| o.status.success())
}

pub fn gh_cli_token() -> Option<String> {
    let output = gh_command().args(["auth", "token"]).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let token = String::from_utf8(output.stdout).ok()?.trim().to_string();
    (!token.is_empty()).then_some(token)
}
