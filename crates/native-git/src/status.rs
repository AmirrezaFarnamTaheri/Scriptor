use std::ffi::OsString;
use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

use scriptor_system_bridge::{ProcessReceipt, ProcessSpec, run_process};
use serde::{Deserialize, Serialize};

use crate::error::GitError;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitChangedFile {
    pub path: String,
    pub status: String,
    pub conflict: bool,
    /// For rename/copy entries, where the file came from. `None` otherwise.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitStatus {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub changed_files: Vec<GitChangedFile>,
    pub clean: bool,
    pub ahead: u32,
    pub behind: u32,
    pub has_upstream: bool,
    pub has_conflicts: bool,
    pub conflicted_files: Vec<GitChangedFile>,
}

/// Always query the working tree. HEAD/index timestamps cannot detect
/// unstaged edits, untracked files, or distinguish repositories reliably.
pub fn git_status(repo_root: &Path) -> Result<GitStatus, GitError> {
    if !is_git_repo(repo_root)? {
        return Ok(GitStatus {
            is_repo: false,
            branch: None,
            changed_files: Vec::new(),
            clean: true,
            ahead: 0,
            behind: 0,
            has_upstream: false,
            has_conflicts: false,
            conflicted_files: Vec::new(),
        });
    }

    let branch = current_branch(repo_root).ok();
    let porcelain = run_git(repo_root, &["status", "--porcelain=1", "-uall"])?;
    let changed_files = parse_porcelain(&porcelain);
    let mut conflicted_files = Vec::new();
    for file in &changed_files {
        if file.conflict {
            conflicted_files.push(file.clone());
        }
    }
    let has_conflicts = !conflicted_files.is_empty();
    let clean = changed_files.is_empty();
    let (ahead, behind, has_upstream) = read_sync_counts(repo_root);

    Ok(GitStatus {
        is_repo: true,
        branch,
        changed_files,
        clean,
        ahead,
        behind,
        has_upstream,
        has_conflicts,
        conflicted_files,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GitCommitOutput {
    pub commit_hash: String,
    pub files_committed: Vec<String>,
}

fn is_git_repo(repo_root: &Path) -> Result<bool, GitError> {
    let output = run_git_receipt(repo_root, &["rev-parse", "--is-inside-work-tree"])?;

    if output.exit_code != 0 {
        return Ok(false);
    }

    Ok(output.stdout.trim() == "true")
}

fn current_branch(repo_root: &Path) -> Result<String, GitError> {
    git_metadata(run_git(repo_root, &["rev-parse", "--abbrev-ref", "HEAD"])?)
}

/// Executes Git and returns stdout exactly as emitted.  Blob reads (`git show`)
/// are user content, so trimming here would silently alter Markdown that ends
/// in whitespace or blank lines.  Call [`git_metadata`] at the narrow call
/// sites that consume line-oriented identifiers and paths.
pub(crate) fn run_git(repo_root: &Path, args: &[&str]) -> Result<String, GitError> {
    run_git_command(repo_root, args, None)
}

fn run_git_command(
    repo_root: &Path,
    args: &[&str],
    index: Option<&Path>,
) -> Result<String, GitError> {
    let output = run_git_receipt_with_index(repo_root, args, index)?;

    if output.exit_code != 0 {
        return Err(GitError::Command(format!(
            "git {} failed: {}",
            args.join(" "),
            output.stderr.trim()
        )));
    }

    Ok(output.stdout)
}

/// Removes only Git's output line terminator from identifier/path output while
/// rejecting unexpected empty metadata before it is used as an argument.
/// Leading or trailing spaces can be meaningful in a repository path, so this
/// deliberately does not use `str::trim`.
pub(crate) fn git_metadata(output: String) -> Result<String, GitError> {
    let value = output.trim_end_matches(['\r', '\n']).to_string();
    if value.is_empty() {
        return Err(GitError::Command("git returned empty metadata".into()));
    }
    Ok(value)
}

fn run_git_receipt(repo_root: &Path, args: &[&str]) -> Result<ProcessReceipt, GitError> {
    run_git_receipt_with_index(repo_root, args, None)
}

/// `git status --porcelain -uall` prints one line per changed or untracked file,
/// and truncated output is refused rather than misread. 256 KiB failed every Git
/// command once a vault had about 6,000 untracked notes (a fresh `git init` on a
/// large vault); 16 MiB covers several hundred thousand paths.
pub(crate) const MAX_GIT_OUTPUT_BYTES: usize = 16 * 1024 * 1024;

fn run_git_receipt_with_index(
    repo_root: &Path,
    args: &[&str],
    index: Option<&Path>,
) -> Result<ProcessReceipt, GitError> {
    ensure_supported_git_version()?;
    let mut spec = ProcessSpec::new("git")
        .args(UNTRUSTED_REPOSITORY_OVERRIDES)
        .args(args.iter().copied())
        .current_dir(repo_root)
        .timeout(Duration::from_secs(30))
        .max_output_bytes(MAX_GIT_OUTPUT_BYTES)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "Never");
    if let Some(index) = index {
        spec = spec.env("GIT_INDEX_FILE", index.as_os_str());
    }
    for (key, value) in git_transport_environment() {
        spec = spec.env(key, value);
    }
    let receipt = run_process(spec).map_err(GitError::Process)?;
    reject_truncated_output(&args.join(" "), receipt)
}

/// A vault is user content, and its `.git/config` travels with a copied or
/// synced folder. `core.fsmonitor` names a program that Git runs for commands as
/// ordinary as `status`, so it is forced off for every invocation. Command-line
/// `-c` values take precedence over repository, global and system config.
pub(crate) const UNTRUSTED_REPOSITORY_OVERRIDES: [&str; 4] = [
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.untrackedCache=false",
];

/// Older Git versions interpret the boolean core.fsmonitor override as a hook
/// command. Reject them before reading a potentially incomplete working tree.
fn is_supported_git_version(stdout: &str) -> bool {
    let Some(version) = stdout.trim().strip_prefix("git version ") else {
        return false;
    };
    let mut parts = version.split_whitespace().next().unwrap_or("").split('.');
    let major = parts.next().and_then(|part| part.parse::<u32>().ok());
    let minor = parts.next().and_then(|part| part.parse::<u32>().ok());
    matches!((major, minor), (Some(major), Some(minor)) if major > 2 || (major == 2 && minor >= 26))
}

pub(crate) fn ensure_supported_git_version() -> Result<(), GitError> {
    static VERIFIED: OnceLock<Result<(), String>> = OnceLock::new();
    let outcome = VERIFIED.get_or_init(|| {
        let receipt = run_process(
            ProcessSpec::new("git")
                .args(["--version"])
                .timeout(Duration::from_secs(5))
                .max_output_bytes(4 * 1024),
        )
        .map_err(|error| format!("unable to check Git version: {error}"))?;
        if receipt.exit_code != 0
            || receipt.stdout_truncated
            || !is_supported_git_version(&receipt.stdout)
        {
            return Err(format!(
                "Git 2.26 or later is required before running repository commands; got {}",
                receipt.stdout.trim()
            ));
        }
        Ok(())
    });
    outcome
        .as_ref()
        .map(|_| ())
        .map_err(|message| GitError::Command(message.clone()))
}

/// The bridge intentionally starts subprocesses with a minimal environment.
/// Keep only the transport credential hand-off variables Git needs for SSH
/// agents and non-interactive askpass helpers; do not inherit arbitrary Git
/// configuration or execution overrides.
const GIT_TRANSPORT_ENVIRONMENT: [&str; 5] = [
    "SSH_AUTH_SOCK",
    "SSH_AGENT_PID",
    "GIT_ASKPASS",
    "SSH_ASKPASS",
    "SSH_ASKPASS_REQUIRE",
];

fn git_transport_environment() -> Vec<(OsString, OsString)> {
    git_transport_environment_from(|key| std::env::var_os(key))
}

fn git_transport_environment_from(
    mut value_for: impl FnMut(&str) -> Option<OsString>,
) -> Vec<(OsString, OsString)> {
    GIT_TRANSPORT_ENVIRONMENT
        .iter()
        .filter_map(|key| value_for(key).map(|value| ((*key).into(), value)))
        .collect()
}

fn reject_truncated_output(
    command: &str,
    receipt: ProcessReceipt,
) -> Result<ProcessReceipt, GitError> {
    if receipt.stdout_truncated {
        return Err(GitError::OutputTruncated {
            command: command.to_string(),
            stream: "stdout",
        });
    }
    if receipt.stderr_truncated {
        return Err(GitError::OutputTruncated {
            command: command.to_string(),
            stream: "stderr",
        });
    }
    Ok(receipt)
}

fn parse_porcelain(output: &str) -> Vec<GitChangedFile> {
    output
        .lines()
        .filter_map(|line| {
            if line.len() < 3 {
                return None;
            }
            let raw_code = &line[..2];
            let rest = line[2..].trim_start();
            if rest.is_empty() {
                return None;
            }

            // Rename/copy entries carry both endpoints: `R  ORIG -> PATH`.
            let (original, path) = match split_rename(rest) {
                Some((original, path)) => (Some(unquote_path(original)), unquote_path(path)),
                None => (None, unquote_path(rest)),
            };
            if path.is_empty() {
                return None;
            }

            Some(GitChangedFile {
                path,
                status: map_status(raw_code.trim()),
                conflict: is_conflict_code(raw_code),
                original_path: original,
            })
        })
        .collect()
}

const RENAME_SEPARATOR: &str = " -> ";

/// Splits `ORIG -> PATH`, skipping over a C-quoted left-hand side so a
/// separator-looking sequence inside a quoted filename is not mistaken for the
/// real separator.
fn split_rename(rest: &str) -> Option<(&str, &str)> {
    let search_from = if rest.starts_with('"') {
        closing_quote_index(rest)? + 1
    } else {
        0
    };
    let offset = rest[search_from..].find(RENAME_SEPARATOR)?;
    let split_at = search_from + offset;
    Some((
        &rest[..split_at],
        &rest[split_at + RENAME_SEPARATOR.len()..],
    ))
}

/// Byte index of the quote that closes the one at index 0, honouring backslash escapes.
fn closing_quote_index(value: &str) -> Option<usize> {
    let bytes = value.as_bytes();
    let mut index = 1;
    while index < bytes.len() {
        match bytes[index] {
            b'\\' => index += 2,
            b'"' => return Some(index),
            _ => index += 1,
        }
    }
    None
}

/// Reverses git's C-style quoting (`core.quotePath`, on by default), which
/// renders every non-ASCII byte as an octal escape inside a quoted string.
/// Unquoted paths are returned as-is.
fn unquote_path(raw: &str) -> String {
    let raw = raw.trim();
    if raw.len() < 2 || !raw.starts_with('"') || !raw.ends_with('"') {
        return raw.to_string();
    }

    let inner = &raw.as_bytes()[1..raw.len() - 1];
    let mut out: Vec<u8> = Vec::with_capacity(inner.len());
    let mut index = 0;
    while index < inner.len() {
        if inner[index] != b'\\' {
            out.push(inner[index]);
            index += 1;
            continue;
        }
        index += 1;
        let Some(&escape) = inner.get(index) else {
            // Trailing backslash: keep it rather than losing a byte.
            out.push(b'\\');
            break;
        };
        index += 1;
        match escape {
            b'a' => out.push(0x07),
            b'b' => out.push(0x08),
            b'f' => out.push(0x0c),
            b'n' => out.push(b'\n'),
            b'r' => out.push(b'\r'),
            b't' => out.push(b'\t'),
            b'v' => out.push(0x0b),
            b'"' | b'\\' => out.push(escape),
            b'0'..=b'7' => {
                // Up to three octal digits, e.g. `\303` for one UTF-8 byte.
                let mut value = u32::from(escape - b'0');
                let mut digits = 1;
                while digits < 3 {
                    match inner.get(index) {
                        Some(&digit @ b'0'..=b'7') => {
                            value = value * 8 + u32::from(digit - b'0');
                            index += 1;
                            digits += 1;
                        }
                        _ => break,
                    }
                }
                out.push(value as u8);
            }
            other => out.push(other),
        }
    }

    match String::from_utf8(out) {
        Ok(s) => s,
        Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
    }
}

fn map_status(code: &str) -> String {
    match code {
        "M" | "MM" | "AM" => "modified".into(),
        "A" | "??" => "added".into(),
        "D" => "deleted".into(),
        "R" => "renamed".into(),
        "UU" | "AA" | "DD" | "AU" | "UA" | "DU" | "UD" => "conflict".into(),
        _ => code.to_ascii_lowercase(),
    }
}

fn is_conflict_code(code: &str) -> bool {
    matches!(code, "UU" | "AA" | "DD" | "AU" | "UA" | "DU" | "UD")
}

fn read_sync_counts(repo_root: &Path) -> (u32, u32, bool) {
    let has_upstream = run_git(repo_root, &["rev-parse", "--abbrev-ref", "@{upstream}"]).is_ok();

    if !has_upstream {
        return (0, 0, false);
    }

    let Ok(output) = run_git(
        repo_root,
        &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
    ) else {
        return (0, 0, true);
    };

    let (ahead, behind) = parse_sync_counts(&output);
    (ahead, behind, true)
}

/// Parses `git rev-list --left-right --count HEAD...@{upstream}` output.
/// The left field counts commits only reachable from HEAD (ahead of upstream);
/// the right field counts commits only reachable from upstream (behind).
fn parse_sync_counts(output: &str) -> (u32, u32) {
    let mut parts = output.split('\t');
    let ahead = parts
        .next()
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or(0);
    let behind = parts
        .next()
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or(0);
    (ahead, behind)
}

pub fn git_show_head_file(repo_root: &Path, path: &str) -> Result<Option<String>, GitError> {
    if !is_git_repo(repo_root)? {
        return Ok(None);
    }

    let normalized = path.replace('\\', "/");
    let spec = format!("HEAD:{normalized}");
    match run_git(repo_root, &["show", &spec]) {
        Ok(content) => Ok(Some(content)),
        Err(GitError::Command(_)) => Ok(None),
        Err(error) => Err(error),
    }
}

/// Common ancestor version of a path during an in-progress merge (`:1:` index stage).
pub fn git_show_merge_base_file(repo_root: &Path, path: &str) -> Result<Option<String>, GitError> {
    if !is_git_repo(repo_root)? {
        return Ok(None);
    }

    let normalized = path.replace('\\', "/");
    let stage_spec = format!(":1:{normalized}");
    match run_git(repo_root, &["show", &stage_spec]) {
        Ok(content) => Ok(Some(content)),
        Err(GitError::Command(_)) => {
            let merge_head = run_git(repo_root, &["rev-parse", "-q", "MERGE_HEAD"])
                .and_then(git_metadata)
                .ok();
            let head = run_git(repo_root, &["rev-parse", "HEAD"])
                .and_then(git_metadata)
                .ok();
            if let (Some(merge_head), Some(head)) = (merge_head, head)
                && let Ok(base) =
                    run_git(repo_root, &["merge-base", &head, &merge_head]).and_then(git_metadata)
            {
                let spec = format!("{base}:{normalized}");
                return match run_git(repo_root, &["show", &spec]) {
                    Ok(content) => Ok(Some(content)),
                    Err(GitError::Command(_)) => Ok(None),
                    Err(error) => Err(error),
                };
            }
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn rejects_legacy_git_versions_before_fsmonitor_override() {
        assert!(!super::is_supported_git_version("git version 1.9.5"));
        assert!(!super::is_supported_git_version("git version 2.25.12"));
        assert!(super::is_supported_git_version("git version 2.26.0"));
        assert!(super::is_supported_git_version(
            "git version 2.56.1.windows.2"
        ));
        assert!(!super::is_supported_git_version("something unexpected"));
    }

    #[test]
    fn status_refresh_detects_unstaged_changes_after_clean_read() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        super::run_git(root, &["init"]).unwrap();
        super::run_git(root, &["config", "user.email", "test@example.invalid"]).unwrap();
        super::run_git(root, &["config", "user.name", "Test"]).unwrap();
        std::fs::write(root.join("note.md"), "before").unwrap();
        super::run_git(root, &["add", "note.md"]).unwrap();
        super::run_git(root, &["commit", "-m", "initial"]).unwrap();
        assert!(super::git_status(root).unwrap().clean);
        std::fs::write(root.join("note.md"), "after with different size").unwrap();
        assert!(!super::git_status(root).unwrap().clean);
        std::fs::write(root.join("untracked.md"), "new").unwrap();
        assert!(
            super::git_status(root)
                .unwrap()
                .changed_files
                .iter()
                .any(|file| file.path == "untracked.md")
        );
    }
    use super::*;
    use scriptor_system_bridge::BridgeError;
    use std::fs;
    use std::process::Command;
    use tempfile::tempdir;

    #[test]
    fn keeps_only_reviewed_git_transport_environment() {
        let environment = git_transport_environment_from(|key| match key {
            "SSH_AUTH_SOCK" => Some("agent.sock".into()),
            "SSH_AGENT_PID" => Some("1234".into()),
            "GIT_ASKPASS" => Some("git-askpass".into()),
            "SSH_ASKPASS" => Some("ssh-askpass".into()),
            "SSH_ASKPASS_REQUIRE" => Some("force".into()),
            _ => None,
        });

        assert_eq!(
            environment,
            vec![
                ("SSH_AUTH_SOCK".into(), "agent.sock".into()),
                ("SSH_AGENT_PID".into(), "1234".into()),
                ("GIT_ASKPASS".into(), "git-askpass".into()),
                ("SSH_ASKPASS".into(), "ssh-askpass".into()),
                ("SSH_ASKPASS_REQUIRE".into(), "force".into()),
            ]
        );
    }

    #[test]
    fn rejects_truncated_git_output() {
        for (stdout_truncated, stderr_truncated, stream) in
            [(true, false, "stdout"), (false, true, "stderr")]
        {
            let receipt = ProcessReceipt {
                program: "git".into(),
                resolved_program: "git".into(),
                program_sha256: None,
                exit_code: 0,
                duration_ms: 0,
                timed_out: false,
                stdout: String::new(),
                stderr: String::new(),
                stdout_truncated,
                stderr_truncated,
            };

            assert!(matches!(
                reject_truncated_output("status --porcelain=1", receipt),
                Err(GitError::OutputTruncated {
                    command,
                    stream: actual_stream,
                }) if command == "status --porcelain=1" && actual_stream == stream
            ));
        }
    }

    #[test]
    fn preserves_bridge_failures_instead_of_reporting_git_missing() {
        let directory = tempdir().expect("tempdir");
        let nonexistent_root = directory.path().join("does-not-exist");

        assert!(matches!(
            run_git(&nonexistent_root, &["status", "--porcelain=1"]),
            Err(GitError::Process(BridgeError::ProcessSpawn { .. }))
        ));
    }

    #[test]
    fn metadata_normalization_preserves_path_whitespace() {
        assert_eq!(
            git_metadata(" .git/index \r\n".into()).unwrap(),
            " .git/index "
        );
        assert!(git_metadata("\n".into()).is_err());
    }

    #[test]
    fn head_and_merge_base_reads_preserve_trailing_blob_whitespace()
    -> Result<(), Box<dyn std::error::Error>> {
        let directory = tempdir()?;
        let root = directory.path();
        run_git(root, &["init", "-b", "main"])?;
        configure_git_identity(root)?;

        let base = "base line\n\n ";
        fs::write(root.join("note.md"), base)?;
        run_git(root, &["add", "note.md"])?;
        run_git(root, &["commit", "-m", "base"])?;
        assert_eq!(git_show_head_file(root, "note.md")?, Some(base.into()));

        run_git(root, &["checkout", "-b", "feature"])?;
        fs::write(root.join("note.md"), "feature line\n")?;
        run_git(root, &["add", "note.md"])?;
        run_git(root, &["commit", "-m", "feature"])?;
        run_git(root, &["checkout", "main"])?;
        fs::write(root.join("note.md"), "main line\n")?;
        run_git(root, &["add", "note.md"])?;
        run_git(root, &["commit", "-m", "main"])?;
        assert!(run_git(root, &["merge", "feature"]).is_err());

        assert_eq!(
            git_show_merge_base_file(root, "note.md")?,
            Some(base.into())
        );
        Ok(())
    }

    fn configure_git_identity(repo: &Path) -> Result<(), Box<dyn std::error::Error>> {
        for (key, value) in [
            ("user.name", "Scriptor Test"),
            ("user.email", "scriptor@test.local"),
        ] {
            let output = Command::new("git")
                .current_dir(repo)
                .args(["config", key, value])
                .output()?;
            if !output.status.success() {
                return Err(format!(
                    "git config {key} failed: {}",
                    String::from_utf8_lossy(&output.stderr)
                )
                .into());
            }
        }
        Ok(())
    }

    fn git_commit(repo: &Path, message: &str) -> Result<(), Box<dyn std::error::Error>> {
        let output = Command::new("git")
            .current_dir(repo)
            .args(["commit", "-m", message])
            .output()?;
        if !output.status.success() {
            return Err(format!(
                "git commit failed: {}",
                String::from_utf8_lossy(&output.stderr)
            )
            .into());
        }
        Ok(())
    }

    #[test]
    fn status_lists_thousands_of_untracked_notes() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        run_git(root, &["init", "-q"])?;
        let folder = root.join("an-imported-folder-with-a-reasonably-long-name");
        fs::create_dir_all(&folder)?;
        for index in 0..7_000 {
            fs::write(folder.join(format!("note number {index:05}.md")), "x")?;
        }
        let status = git_status(root)?;
        assert_eq!(status.changed_files.len(), 7_000);
        assert!(!status.clean);
        Ok(())
    }

    #[test]
    fn parse_sync_counts_maps_left_field_to_ahead() {
        // `rev-list --left-right --count HEAD...@{upstream}` prints <ahead>\t<behind>.
        assert_eq!(parse_sync_counts("2\t5"), (2, 5));
        assert_eq!(parse_sync_counts("0\t0"), (0, 0));
        assert_eq!(parse_sync_counts("garbage"), (0, 0));
    }

    #[test]
    fn ahead_counts_local_commits_not_pushed() -> Result<(), Box<dyn std::error::Error>> {
        let origin = tempdir()?;
        Command::new("git")
            .args(["init", origin.path().to_str().unwrap()])
            .output()?;
        configure_git_identity(origin.path())?;
        fs::write(origin.path().join("note.md"), "# One\n")?;
        Command::new("git")
            .current_dir(origin.path())
            .args(["add", "note.md"])
            .output()?;
        git_commit(origin.path(), "init")?;

        let clones = tempdir()?;
        let work = clones.path().join("work");
        let clone_output = Command::new("git")
            .args([
                "clone",
                origin.path().to_str().unwrap(),
                work.to_str().unwrap(),
            ])
            .output()?;
        if !clone_output.status.success() {
            return Err(format!(
                "git clone failed: {}",
                String::from_utf8_lossy(&clone_output.stderr)
            )
            .into());
        }
        configure_git_identity(&work)?;
        fs::write(work.join("note.md"), "# Two\n")?;
        Command::new("git")
            .current_dir(&work)
            .args(["add", "note.md"])
            .output()?;
        git_commit(&work, "local change")?;

        let status = git_status(&work)?;
        assert!(status.has_upstream);
        assert_eq!(status.ahead, 1, "local-only commit must count as ahead");
        assert_eq!(status.behind, 0);
        Ok(())
    }

    #[test]
    fn detects_conflict_entries_from_porcelain() {
        let files = parse_porcelain("UU notes/conflict.md\n");
        assert_eq!(files.len(), 1);
        assert!(files[0].conflict);
        assert_eq!(files[0].status, "conflict");
    }

    #[test]
    fn parses_c_quoted_unicode_path() {
        // `core.quotePath` is on by default, so git emits non-ASCII names
        // octal-escaped inside double quotes.
        let files = parse_porcelain("?? \"na\\303\\257ve note.md\"\n");
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "naïve note.md");
        assert_eq!(files[0].status, "added");
        assert!(files[0].original_path.is_none());
    }

    #[test]
    fn parses_rename_entry_into_both_endpoints() {
        let files = parse_porcelain("R  old.md -> new.md\n");
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "new.md");
        assert_eq!(files[0].original_path.as_deref(), Some("old.md"));
        assert_eq!(files[0].status, "renamed");
    }

    #[test]
    fn parses_rename_entry_with_quoted_unicode_endpoints() {
        let files = parse_porcelain("R  \"caf\\303\\251.md\" -> \"r\\303\\251sum\\303\\251.md\"\n");
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "résumé.md");
        assert_eq!(files[0].original_path.as_deref(), Some("café.md"));
    }

    #[test]
    fn rename_separator_inside_a_quoted_name_is_not_a_split_point() {
        let files = parse_porcelain("R  \"a -> b.md\" -> \"c.md\"\n");
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].original_path.as_deref(), Some("a -> b.md"));
        assert_eq!(files[0].path, "c.md");
    }

    #[test]
    fn unquotes_escaped_control_characters() {
        assert_eq!(unquote_path(r#""tab\there.md""#), "tab\there.md");
        assert_eq!(unquote_path(r#""quote\"name.md""#), "quote\"name.md");
        assert_eq!(unquote_path(r#""back\\slash.md""#), "back\\slash.md");
        assert_eq!(unquote_path("plain.md"), "plain.md");
    }

    #[test]
    fn reports_unicode_and_renamed_paths_from_a_real_repo() -> Result<(), Box<dyn std::error::Error>>
    {
        let dir = tempdir()?;
        Command::new("git")
            .args(["init", dir.path().to_str().unwrap()])
            .output()?;
        configure_git_identity(dir.path())?;
        fs::write(dir.path().join("old.md"), "# Old\n")?;
        Command::new("git")
            .current_dir(dir.path())
            .args(["add", "old.md"])
            .output()?;
        git_commit(dir.path(), "init")?;

        Command::new("git")
            .current_dir(dir.path())
            .args(["mv", "old.md", "new.md"])
            .output()?;
        fs::write(dir.path().join("café.md"), "# Café\n")?;

        let status = git_status(dir.path())?;
        let unicode = status
            .changed_files
            .iter()
            .find(|file| file.path == "café.md")
            .ok_or("unicode path missing from status")?;
        assert!(unicode.original_path.is_none());

        let renamed = status
            .changed_files
            .iter()
            .find(|file| file.status == "renamed")
            .ok_or("rename entry missing from status")?;
        assert_eq!(renamed.path, "new.md");
        assert_eq!(renamed.original_path.as_deref(), Some("old.md"));
        Ok(())
    }

    #[test]
    fn reports_changes_in_fixture_repo() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempdir()?;
        Command::new("git")
            .args(["init", dir.path().to_str().unwrap()])
            .output()?;
        fs::write(dir.path().join("note.md"), "# Note\n")?;

        let status = git_status(dir.path())?;
        assert!(status.is_repo);
        assert!(!status.clean);
        assert_eq!(status.changed_files.len(), 1);
        Ok(())
    }

    #[test]
    fn show_head_returns_committed_content() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempdir()?;
        Command::new("git")
            .args(["init", dir.path().to_str().unwrap()])
            .output()?;
        fs::write(dir.path().join("note.md"), "# Committed\n")?;
        Command::new("git")
            .current_dir(dir.path())
            .args(["add", "note.md"])
            .output()?;
        configure_git_identity(dir.path())?;
        git_commit(dir.path(), "init")?;
        fs::write(dir.path().join("note.md"), "# Working\n")?;

        let head = git_show_head_file(dir.path(), "note.md")?.unwrap_or_default();
        assert!(head.contains("Committed"));
        Ok(())
    }

    #[test]
    fn show_merge_base_returns_none_without_merge() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempdir()?;
        Command::new("git")
            .args(["init", dir.path().to_str().unwrap()])
            .output()?;
        fs::write(dir.path().join("note.md"), "# Note\n")?;
        Command::new("git")
            .current_dir(dir.path())
            .args(["add", "note.md"])
            .output()?;
        configure_git_identity(dir.path())?;
        git_commit(dir.path(), "init")?;

        let base = git_show_merge_base_file(dir.path(), "note.md")?;
        assert!(base.is_none());
        Ok(())
    }
}
