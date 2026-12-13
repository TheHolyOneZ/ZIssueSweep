use std::time::Duration;

use reqwest::{Method, Url};
use serde::Deserialize;
use tokio_util::sync::CancellationToken;

use crate::{
    client::{GithubClient, Priority},
    error::{GhError, GhResult},
};

pub const MAX_ASSET_BYTES: usize = 10 * 1024 * 1024;

const TYPES: &[(&str, &str)] = &[
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("svg", "image/svg+xml"),
    ("mp4", "video/mp4"),
    ("mov", "video/quicktime"),
    ("webm", "video/webm"),
];

pub fn asset_type(name: &str) -> Option<&'static str> {
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    TYPES.iter().find(|(e, _)| *e == ext).map(|(_, t)| *t)
}

fn asset_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let clean: String = base.chars().filter(|c| !c.is_control()).collect();
    clean.trim().to_string()
}

#[derive(Debug, Deserialize)]
struct RepoTarget {
    id: i64,
    #[serde(default)]
    permissions: Option<RepoPermissions>,
}

#[derive(Debug, Default, Deserialize)]
struct RepoPermissions {
    #[serde(default)]
    push: bool,
}

#[derive(Debug, Deserialize)]
struct Asset {
    url: String,
}

fn no_write(full: &str) -> GhError {
    GhError::Forbidden {
        message: format!("GitHub only takes images from apps where you have write access to {full}."),
        sso_url: None,
    }
}

impl GithubClient {
    pub async fn upload_asset(
        &self,
        full: &str,
        name: &str,
        bytes: Vec<u8>,
        cancel: &CancellationToken,
    ) -> GhResult<String> {
        let uploads = self.host.uploads.clone().ok_or_else(|| {
            GhError::Validation("GitHub Enterprise Server doesn't take images from apps yet.".into())
        })?;
        let name = asset_name(name);
        let content_type = asset_type(&name).ok_or_else(|| {
            GhError::Validation("GitHub takes PNG, JPEG, GIF, WebP, SVG, MP4, MOV and WebM files.".into())
        })?;
        if bytes.is_empty() {
            return Err(GhError::Validation(format!("{name} is empty.")));
        }
        if bytes.len() > MAX_ASSET_BYTES {
            return Err(GhError::Validation(format!("{name} is over GitHub's limit of 10 MB.")));
        }
        let repo = self
            .rest::<RepoTarget>(
                Method::GET,
                &format!("/repos/{full}"),
                None,
                None,
                None,
                Priority::Interactive,
                cancel,
            )
            .await?
            .body
            .ok_or_else(|| GhError::NotFound(format!("{full} isn't available")))?;
        if !repo.permissions.unwrap_or_default().push {
            return Err(no_write(full));
        }
        let url = Url::parse_with_params(
            &format!("{uploads}/user-attachments/assets"),
            &[
                ("name", name.as_str()),
                ("content_type", content_type),
                ("repository_id", &repo.id.to_string()),
            ],
        )
        .map_err(|e| GhError::Validation(e.to_string()))?;
        let asset: Asset = self.upload(url, bytes, Duration::from_secs(240), cancel).await.map_err(|e| match e {
            GhError::NotFound(_) => GhError::Forbidden {
                message: format!(
                    "GitHub refused the upload to {full}. It needs write access, and fine-grained tokens can't upload."
                ),
                sso_url: None,
            },
            other => other,
        })?;
        if asset.url.is_empty() {
            return Err(GhError::Decode("no link for the upload".into()));
        }
        Ok(asset.url)
    }
}

#[cfg(test)]
mod tests {
    use super::{asset_name, asset_type};

    #[test]
    fn types_come_from_the_extension() {
        assert_eq!(asset_type("shot.PNG"), Some("image/png"));
        assert_eq!(asset_type("a.b.jpeg"), Some("image/jpeg"));
        assert_eq!(asset_type("clip.mov"), Some("video/quicktime"));
        assert_eq!(asset_type("notes.txt"), None);
        assert_eq!(asset_type("png"), None);
    }

    #[test]
    fn names_lose_their_folders() {
        assert_eq!(asset_name("C:\\Users\\me\\shot.png"), "shot.png");
        assert_eq!(asset_name("/home/me/shot one.png"), "shot one.png");
        assert_eq!(asset_name("shot\n.png "), "shot.png");
    }
}
