//! Explicit, reviewed single-source-file synchronization through Overleaf's supported Git bridge.
use crate::authorization::{SensitiveOperation, require_sensitive_operation};
use crate::state::{AppState, active_session};
use scriptor_system_bridge::process::{ProcessSpec, run_process};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::Path,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

const LIMIT: usize = 2 * 1024 * 1024;
#[derive(Clone, Debug, Serialize)]
pub struct OverleafSnapshot {
    #[serde(skip_serializing_if = "Option::is_none")]
    watch_id: Option<String>,
    head: String,
    author: Option<String>,
    content: Option<String>,
    content_hash: Option<String>,
}
fn validate(project: &str, path: &str) -> Result<(), String> {
    if !(6..=64).contains(&project.len())
        || !project
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Invalid Overleaf Cloud project ID".into());
    }
    if path.len() > 1024
        || path.contains(['\\', ':', '%'])
        || path.chars().any(char::is_control)
        || path
            .split('/')
            .any(|p| p.is_empty() || p.starts_with('.') || p.ends_with(['.', ' ']))
        || !matches!(
            path.rsplit('.')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str(),
            "tex" | "ltx" | "bib"
        )
    {
        return Err("Overleaf sync requires a literal relative TeX or BibTeX file path".into());
    }
    Ok(())
}
fn hash(content: &str) -> String {
    Sha256::digest(content.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
fn git(root: &Path, args: &[&str], network: bool) -> Result<String, String> {
    let mut spec = ProcessSpec::new("git")
        .args([
            "-c",
            "core.hooksPath=disabled-scriptor-hooks",
            "-c",
            "core.autocrlf=false",
            "-c",
            "protocol.file.allow=never",
            "-c",
            "protocol.ext.allow=never",
            "-c",
            "http.followRedirects=false",
        ])
        .args(args.iter().copied())
        .current_dir(root)
        .timeout(Duration::from_secs(60))
        .max_output_bytes(LIMIT + 8192);
    if !network {
        // Remote attributes cannot call user-defined smudge/clean filters.
        spec = spec
            .env(
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            )
            .env(
                "GIT_CONFIG_SYSTEM",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            );
    }
    let receipt = run_process(spec).map_err(|_| "Overleaf Git operation failed or exceeded its deadline. Configure the official Git token in your OS credential manager and confirm project Git access.".to_string())?;
    if receipt.exit_code != 0 || receipt.stdout_truncated || receipt.stderr_truncated {
        return Err("Overleaf Git operation was refused or exceeded its output limit. Check saved Git credentials, premium access and remote changes; no force push is attempted.".into());
    }
    Ok(receipt.stdout)
}
fn checkout(project: &str) -> Result<tempfile::TempDir, String> {
    let temp = tempfile::tempdir().map_err(|_| "Cannot create isolated Overleaf snapshot")?;
    let url = format!("https://git@git.overleaf.com/{project}");
    git(
        temp.path(),
        &[
            "clone",
            "--depth",
            "1",
            "--no-checkout",
            "--single-branch",
            "--",
            &url,
            "project",
        ],
        true,
    )?;
    git(&temp.path().join("project"), &["read-tree", "HEAD"], false)?;
    Ok(temp)
}
fn snapshot(root: &Path, path: &str) -> Result<OverleafSnapshot, String> {
    let head = git(root, &["rev-parse", "--verify", "HEAD"], false)?
        .trim()
        .to_string();
    if !head.bytes().all(|b| b.is_ascii_hexdigit()) || !matches!(head.len(), 40 | 64) {
        return Err("Invalid Overleaf remote revision".into());
    }
    let literal = format!(":(literal){path}");
    let tree = git(root, &["ls-tree", "-r", "HEAD", "--", &literal], false)?;
    if tree.trim().is_empty() {
        return Ok(OverleafSnapshot {
            watch_id: None,
            author: None,
            head,
            content: None,
            content_hash: None,
        });
    }
    if tree.lines().count() != 1
        || !tree.starts_with("100644 blob ") && !tree.starts_with("100755 blob ")
    {
        return Err(
            "Overleaf source must be one regular file, without symbolic links or submodules".into(),
        );
    }
    let blob = format!("HEAD:{path}");
    let size: usize = git(root, &["cat-file", "-s", &blob], false)?
        .trim()
        .parse()
        .map_err(|_| "Invalid remote file size")?;
    if size > LIMIT {
        return Err("Overleaf source exceeds 2 MiB".into());
    }
    let object_id = tree
        .split_whitespace()
        .nth(2)
        .ok_or("Invalid remote source object")?;
    let content = git(root, &["cat-file", "blob", object_id], false)?;
    if content.len() > LIMIT || content.contains('\0') {
        return Err("Overleaf source exceeds 2 MiB or contains binary data".into());
    }
    // The process broker decodes output. Verify raw blob identity to reject
    // invalid UTF-8 replacement and preserve attributes-independent EOL.
    let mut checked =
        tempfile::NamedTempFile::new().map_err(|_| "Cannot verify remote source bytes")?;
    checked
        .write_all(content.as_bytes())
        .map_err(|_| "Cannot verify remote source bytes")?;
    let checked_path = checked
        .path()
        .to_str()
        .ok_or("Cannot encode temporary source path")?;
    if git(
        root,
        &["hash-object", "--no-filters", "--", checked_path],
        false,
    )?
    .trim()
        != object_id
    {
        return Err("Overleaf source must contain unchanged UTF-8 bytes".into());
    }
    Ok(OverleafSnapshot {
        watch_id: None,
        head,
        author: git(root, &["log", "-1", "--format=%an", "HEAD"], false)
            .ok()
            .map(|name| {
                name.trim()
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(100)
                    .collect::<String>()
            })
            .filter(|name| !name.is_empty()),
        content_hash: Some(hash(&content)),
        content: Some(content),
    })
}
fn push(
    root: &Path,
    path: &str,
    content: &str,
    expected_head: &str,
    expected_hash: Option<&str>,
    author: &str,
) -> Result<OverleafSnapshot, String> {
    let before = snapshot(root, path)?;
    if before.head != expected_head || before.content_hash.as_deref() != expected_hash {
        return Err("Overleaf changed since review. Fetch a new preview before sharing; no files were pushed.".into());
    }
    if before.content.as_deref() == Some(content) {
        return Ok(before);
    }
    stage_reviewed_source(root, path, content, author)?;
    // Non-fast-forward rejection also protects advances after the fresh checkout.
    git(root, &["push", "origin", "HEAD"], true)?;
    snapshot(root, path)
}
fn stage_reviewed_source(
    root: &Path,
    path: &str,
    content: &str,
    author: &str,
) -> Result<(), String> {
    // A no-checkout clone has no initialized index. Preserve the complete
    // remote tree before replacing the one reviewed source entry.
    git(root, &["read-tree", "HEAD"], false)?;
    let target = root.join(path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|_| "Cannot stage source directory")?;
    }
    fs::write(&target, content).map_err(|_| "Cannot stage source")?;
    let literal = format!(":(literal){path}");
    let previous = git(root, &["ls-tree", "HEAD", "--", &literal], false)?;
    let mode = if previous.starts_with("100755 blob ") {
        "100755"
    } else {
        "100644"
    };
    // Stage exact bytes rather than Git's attribute-driven clean/EOL filters.
    let target_name = target.to_str().ok_or("Cannot encode staged source path")?;
    let object = git(
        root,
        &["hash-object", "-w", "--no-filters", "--", target_name],
        false,
    )?;
    git(
        root,
        &[
            "update-index",
            "--add",
            "--cacheinfo",
            mode,
            object.trim(),
            path,
        ],
        false,
    )?;
    git(
        root,
        &[
            "-c",
            &format!("user.name={author}"),
            "-c",
            "user.email=scriptor@localhost",
            "-c",
            "commit.gpgSign=false",
            "commit",
            "-m",
            "Update reviewed source from Scriptor",
        ],
        false,
    )?;
    Ok(())
}
struct FileWatch {
    vault: String,
    project: String,
    path: String,
    deadline: Instant,
    next: Instant,
    remaining: u32,
}

impl FileWatch {
    fn take(&mut self, vault: &str, project: &str, path: &str, now: Instant) -> Result<(), String> {
        if self.vault != vault || self.project != project || self.path != path {
            return Err("Overleaf watch belongs to another file".into());
        }
        if now >= self.deadline || self.remaining == 0 {
            return Err("Overleaf watch expired. Restart auto-sync.".into());
        }
        if now < self.next {
            return Err("Overleaf checks must be at least one second apart".into());
        }
        self.remaining -= 1;
        self.next = now + Duration::from_secs(1);
        Ok(())
    }
}

static WATCHES: LazyLock<Mutex<HashMap<String, FileWatch>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// Until the first snapshot reaches the caller, no client knows the watch ID
// to release it on a checkout error, worker failure or cancelled command.
struct PendingWatch(Option<String>);

impl Drop for PendingWatch {
    fn drop(&mut self) {
        if let Some(id) = self.0.take()
            && let Ok(mut watches) = WATCHES.lock()
        {
            watches.remove(&id);
        }
    }
}

pub(super) fn stop_watch(id: &str, vault: &str) -> Result<(), String> {
    let mut watches = WATCHES.lock().map_err(|_| "Overleaf watch lock failed")?;
    if watches.get(id).is_some_and(|entry| entry.vault != vault) {
        return Err("Overleaf watch belongs to another vault".into());
    }
    watches.remove(id);
    Ok(())
}

fn matches_head(refs: &str, known: &str) -> bool {
    matches!(known.len(), 40 | 64)
        && known.bytes().all(|b| b.is_ascii_hexdigit())
        && refs.trim_end().split_once('\t') == Some((known, "HEAD"))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Keep the existing desktop invocation fields.
pub async fn overleaf_read(
    state: tauri::State<'_, AppState>,
    project_id: String,
    path: String,
    expected_vault_id: String,
    authorization_token: Option<String>,
    watch: Option<bool>,
    watch_id: Option<String>,
    known_head: Option<String>,
) -> Result<Option<OverleafSnapshot>, String> {
    if known_head.is_some() && watch_id.is_none() {
        return Err("A cached revision requires an active watch".into());
    }
    validate(&project_id, &path)?;
    let watching = watch.unwrap_or(false);
    let first_read = watching && watch_id.is_none();
    let watch_id = {
        let session = active_session(&state)?;
        if session.descriptor.id != expected_vault_id {
            return Err("Vault changed; reopen Overleaf sync".into());
        }
        let now = Instant::now();
        if let Some(id) = watch_id {
            if !watching || authorization_token.is_some() {
                return Err("Invalid Overleaf watch request".into());
            }
            WATCHES
                .lock()
                .map_err(|_| "Overleaf watch lock failed")?
                .get_mut(&id)
                .ok_or("Overleaf watch expired")?
                .take(&expected_vault_id, &project_id, &path, now)?;
            Some(id)
        } else {
            let action = if watching { "watch" } else { "read" };
            require_sensitive_operation(
                &state,
                authorization_token
                    .as_deref()
                    .ok_or("Overleaf approval required")?,
                SensitiveOperation::GitPull,
                Some(&format!("overleaf:{action}:{project_id}:{path}")),
                Some(&expected_vault_id),
            )?;
            if watching {
                let mut watches = WATCHES.lock().map_err(|_| "Overleaf watch lock failed")?;
                watches.retain(|_, entry| {
                    entry.deadline > now
                        && entry.remaining > 0
                        && !(entry.vault == expected_vault_id
                            && entry.project == project_id
                            && entry.path == path)
                });
                if watches.len() >= 16 {
                    return Err("Too many active Overleaf watches".into());
                }
                let id = format!("overleaf_{}", uuid::Uuid::new_v4());
                watches.insert(
                    id.clone(),
                    FileWatch {
                        vault: expected_vault_id,
                        project: project_id.clone(),
                        path: path.clone(),
                        deadline: now + Duration::from_secs(900),
                        next: now + Duration::from_secs(1),
                        remaining: 899,
                    },
                );
                Some(id)
            } else {
                None
            }
        }
    };
    let mut pending = PendingWatch(watch_id.clone().filter(|_| first_read));
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        if let Some(head) = known_head {
            let probe =
                tempfile::tempdir().map_err(|_| "Cannot isolate Overleaf revision check")?;
            let url = format!("https://git@git.overleaf.com/{project_id}");
            let refs = git(
                probe.path(),
                &["ls-remote", "--exit-code", &url, "HEAD"],
                true,
            )?;
            if matches_head(&refs, &head) {
                return Ok(None);
            }
        }
        let temp = checkout(&project_id)?;
        let mut result = snapshot(&temp.path().join("project"), &path)?;
        result.watch_id = watch_id;
        Ok(Some(result))
    })
    .await
    .map_err(|_| "Overleaf snapshot worker failed")?;
    if outcome.is_ok() {
        pending.0 = None;
    }
    outcome
}
#[tauri::command]
// Flat Tauri wire arguments include broker context and both remote CAS values.
#[allow(clippy::too_many_arguments)]
pub async fn overleaf_push(
    state: tauri::State<'_, AppState>,
    project_id: String,
    path: String,
    content: String,
    expected_head: String,
    expected_remote_hash: Option<String>,
    author_name: Option<String>,
    expected_vault_id: String,
    authorization_token: String,
) -> Result<OverleafSnapshot, String> {
    validate(&project_id, &path)?;
    let author = author_name.unwrap_or_else(|| "Scriptor".into());
    if author.is_empty()
        || author.len() > 100
        || author.trim() != author
        || !author
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
    {
        return Err("Invalid public Overleaf byline".into());
    }
    if content.len() > LIMIT
        || content.contains('\0')
        || !matches!(expected_head.len(), 40 | 64)
        || !expected_head.bytes().all(|b| b.is_ascii_hexdigit())
        || expected_remote_hash
            .as_ref()
            .is_some_and(|h| h.len() != 64 || !h.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err("Invalid reviewed Overleaf source or revision".into());
    }
    {
        let session = active_session(&state)?;
        if session.descriptor.id != expected_vault_id {
            return Err("Vault changed; reopen Overleaf sync".into());
        }
        require_sensitive_operation(
            &state,
            &authorization_token,
            SensitiveOperation::GitPush,
            Some(&format!(
                "overleaf:push:{project_id}:{path}:{expected_head}:{author}"
            )),
            Some(&expected_vault_id),
        )?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let temp = checkout(&project_id)?;
        push(
            &temp.path().join("project"),
            &path,
            &content,
            &expected_head,
            expected_remote_hash.as_deref(),
            &author,
        )
    })
    .await
    .map_err(|_| "Overleaf sharing worker failed")?
}
#[cfg(test)]
mod tests {
    #[test]
    fn only_a_matching_head_skips_checkout() {
        let hash = "a".repeat(40);
        assert!(super::matches_head(&format!("{hash}\tHEAD\n"), &hash));
        assert!(!super::matches_head(
            &format!("{hash}\trefs/heads/main"),
            &hash
        ));
        assert!(!super::matches_head(
            &format!("{hash}\tHEAD"),
            &"b".repeat(40)
        ));
        assert!(!super::matches_head("abc\tHEAD", "abc"));
    }

    use super::*;
    #[test]
    fn failed_initial_read_releases_only_its_own_watch() {
        let id = uuid::Uuid::new_v4().to_string();
        let other = uuid::Uuid::new_v4().to_string();
        let now = Instant::now();
        for key in [&id, &other] {
            WATCHES.lock().unwrap().insert(
                key.clone(),
                FileWatch {
                    vault: "vault".into(),
                    project: "project".into(),
                    path: "a.tex".into(),
                    deadline: now + Duration::from_secs(900),
                    next: now,
                    remaining: 899,
                },
            );
        }
        drop(PendingWatch(Some(id.clone())));
        let mut watches = WATCHES.lock().unwrap();
        assert!(!watches.contains_key(&id));
        assert!(watches.remove(&other).is_some());
    }

    #[test]
    fn watch_only_reads_its_approved_file_within_budget() {
        let now = Instant::now();
        let mut watch = FileWatch {
            vault: "vault".into(),
            project: "project".into(),
            path: "a.tex".into(),
            deadline: now + Duration::from_secs(900),
            next: now,
            remaining: 2,
        };
        assert!(watch.take("wrong", "project", "a.tex", now).is_err());
        assert!(watch.take("vault", "wrong", "a.tex", now).is_err());
        assert!(watch.take("vault", "project", "b.tex", now).is_err());
        assert!(watch.take("vault", "project", "a.tex", now).is_ok());
        assert!(watch.take("vault", "project", "a.tex", now).is_err());
        assert!(
            watch
                .take("vault", "project", "a.tex", now + Duration::from_secs(1))
                .is_ok()
        );
        assert!(
            watch
                .take("vault", "project", "a.tex", now + Duration::from_secs(20))
                .is_err()
        );
        watch.remaining = 1;
        assert!(
            watch
                .take("vault", "project", "a.tex", watch.deadline)
                .is_err()
        );
    }

    #[test]
    fn rejects_credentials_paths_and_non_source_files() {
        assert!(validate("abcdef123456", "chapters/main.tex").is_ok());
        for project in ["https://evil.test", "token@host", "abc", "abcdef?x"] {
            assert!(validate(project, "main.tex").is_err());
        }
        for path in [
            "../main.tex",
            ".git/config",
            "a\\b.tex",
            "main.md",
            "a//b.tex",
        ] {
            assert!(validate("abcdef123456", path).is_err());
        }
    }
    #[test]
    fn snapshot_preserves_utf8_line_endings_and_rejects_stale_review_without_mutation() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        git(root, &["init"], false).unwrap();
        let text = "\\section{سلام}\r\nLiteral Markdown **kept**\r\n";
        fs::write(root.join("main.tex"), text).unwrap();
        git(root, &["add", "--", "main.tex"], false).unwrap();
        git(
            root,
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@localhost",
                "-c",
                "commit.gpgSign=false",
                "commit",
                "-m",
                "fixture",
            ],
            false,
        )
        .unwrap();
        let remote = snapshot(root, "main.tex").unwrap();
        assert_eq!(remote.content.as_deref(), Some(text));
        assert_eq!(remote.author.as_deref(), Some("Fixture"));
        assert_eq!(remote.content_hash.as_deref(), Some(hash(text).as_str()));
        let error = push(
            root,
            "main.tex",
            "replacement",
            &"0".repeat(40),
            remote.content_hash.as_deref(),
            "Alice",
        )
        .unwrap_err();
        assert!(error.contains("changed since review"));
        assert_eq!(fs::read_to_string(root.join("main.tex")).unwrap(), text);
        let absent = snapshot(root, "other.bib").unwrap();
        assert_eq!(absent.content, None);
        assert_eq!(absent.content_hash, None);
        // Remote attributes must not normalize an already committed CRLF blob.
        fs::write(root.join(".gitattributes"), "*.tex text eol=lf\n").unwrap();
        fs::write(root.join("invalid.tex"), [0xff, 0xfe, b'x']).unwrap();
        git(root, &["add", "--", ".gitattributes", "invalid.tex"], false).unwrap();
        git(
            root,
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@localhost",
                "-c",
                "commit.gpgSign=false",
                "commit",
                "-m",
                "attributes and invalid source",
            ],
            false,
        )
        .unwrap();
        assert_eq!(
            snapshot(root, "main.tex").unwrap().content.as_deref(),
            Some(text)
        );
        assert!(
            snapshot(root, "invalid.tex")
                .unwrap_err()
                .contains("unchanged UTF-8 bytes")
        );
        let reviewed_crlf = "Reviewed byte-preserved source\r\n";
        stage_reviewed_source(root, "main.tex", reviewed_crlf, "Bob").unwrap();
        assert_eq!(
            snapshot(root, "main.tex").unwrap().author.as_deref(),
            Some("Bob")
        );
        assert_eq!(
            snapshot(root, "main.tex").unwrap().content.as_deref(),
            Some(reviewed_crlf)
        );
    }
    #[test]
    fn selective_commit_initializes_empty_index_and_preserves_unselected_project_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        git(root, &["init"], false).unwrap();
        fs::write(root.join("main.tex"), "old selected source").unwrap();
        fs::write(root.join("references.bib"), "unchanged bibliography").unwrap();
        git(root, &["add", "--", "main.tex", "references.bib"], false).unwrap();
        git(
            root,
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@localhost",
                "-c",
                "commit.gpgSign=false",
                "commit",
                "-m",
                "fixture",
            ],
            false,
        )
        .unwrap();
        let sibling_before = git(root, &["rev-parse", "HEAD:references.bib"], false).unwrap();
        // Model --no-checkout: an empty index and absent unselected worktree file.
        git(root, &["read-tree", "--empty"], false).unwrap();
        fs::remove_file(root.join("references.bib")).unwrap();
        stage_reviewed_source(root, "main.tex", "reviewed selected source", "Alice").unwrap();
        assert_eq!(
            git(root, &["rev-parse", "HEAD:references.bib"], false).unwrap(),
            sibling_before
        );
        assert_eq!(
            git(root, &["show", "HEAD:main.tex"], false).unwrap(),
            "reviewed selected source"
        );
        assert!(!root.join("references.bib").exists());
        assert_eq!(
            git(
                root,
                &["diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"],
                false
            )
            .unwrap()
            .trim(),
            "main.tex"
        );
    }
}
