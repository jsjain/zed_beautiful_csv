use std::fs;

use zed_extension_api::{
    self as zed, serde_json::Value, settings::LspSettings, DownloadedFileType,
    GithubReleaseOptions, LanguageServerId, LanguageServerInstallationStatus, Result,
};

const REPO: &str = "jsjain/zed_beautiful_csv";
const SERVER_ASSET: &str = "beautiful-csv-server.js";

struct BeautifulCsv {
    cached_server: Option<String>,
}

impl BeautifulCsv {
    /// Returns the path of the server script, downloading the latest release asset if needed.
    fn server_script(&mut self, id: &LanguageServerId) -> Result<String> {
        if let Some(path) = &self.cached_server {
            if fs::metadata(path).is_ok() {
                return Ok(path.clone());
            }
        }

        zed::set_language_server_installation_status(
            id,
            &LanguageServerInstallationStatus::CheckingForUpdate,
        );
        let release = zed::latest_github_release(
            REPO,
            GithubReleaseOptions {
                require_assets: true,
                pre_release: false,
            },
        )?;
        let asset = release
            .assets
            .iter()
            .find(|a| a.name == SERVER_ASSET)
            .ok_or_else(|| format!("release {} has no {SERVER_ASSET}", release.version))?;

        let dir = format!("server-{}", release.version);
        let path = format!("{dir}/{SERVER_ASSET}");
        if fs::metadata(&path).is_err() {
            zed::set_language_server_installation_status(
                id,
                &LanguageServerInstallationStatus::Downloading,
            );
            fs::create_dir_all(&dir).map_err(|e| format!("create {dir}: {e}"))?;
            zed::download_file(&asset.download_url, &path, DownloadedFileType::Uncompressed)
                .map_err(|e| format!("download {SERVER_ASSET}: {e}"))?;
            for entry in fs::read_dir(".").map_err(|e| e.to_string())?.flatten() {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                if name.starts_with("server-") && name != dir {
                    fs::remove_dir_all(entry.path()).ok();
                }
            }
        }

        self.cached_server = Some(path.clone());
        Ok(path)
    }

    fn user_settings(id: &LanguageServerId, worktree: &zed::Worktree) -> Option<Value> {
        LspSettings::for_worktree(id.as_ref(), worktree)
            .ok()
            .and_then(|s| s.settings)
    }
}

impl zed::Extension for BeautifulCsv {
    fn new() -> Self {
        Self {
            cached_server: None,
        }
    }

    fn language_server_command(
        &mut self,
        id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<zed::Command> {
        // A user-configured binary (lsp."beautiful-csv".binary) wins: used for local development.
        let binary = LspSettings::for_worktree(id.as_ref(), worktree)
            .ok()
            .and_then(|s| s.binary);
        if let Some(path) = binary.as_ref().and_then(|b| b.path.clone()) {
            return Ok(zed::Command {
                command: path,
                args: binary.and_then(|b| b.arguments).unwrap_or_default(),
                env: Default::default(),
            });
        }

        let script = self.server_script(id)?;
        let script = std::env::current_dir()
            .map_err(|e| e.to_string())?
            .join(script)
            .to_string_lossy()
            .into_owned();
        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: vec![script, "--stdio".into()],
            env: Default::default(),
        })
    }

    fn language_server_initialization_options(
        &mut self,
        id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<Value>> {
        Ok(Self::user_settings(id, worktree))
    }

    fn language_server_workspace_configuration(
        &mut self,
        id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<Value>> {
        Ok(Self::user_settings(id, worktree))
    }
}

zed::register_extension!(BeautifulCsv);
