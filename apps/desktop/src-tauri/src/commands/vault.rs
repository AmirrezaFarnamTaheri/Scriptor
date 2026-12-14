use chrono::NaiveDate;
use scriptor_indexer::{
    ViewNoteHit, health_report_json, incremental_notes_index, list_view_notes,
    list_view_notes_page, open_cache_for_session,
};
use scriptor_vault::{
    ActivityLogEntry, DailyNotePlan, DeleteNoteOutput, FrontmatterFieldOutput,
    ImportObsidianOptions, ImportResult, LinkRewriteApplyOutput, LinkRewritePreview,
    LintApplyOutput, NoteHistoryEntry, OpenVaultOutput, RULE_MISSING_HEADING,
    RULE_STALE_DEFINITIONS, RecentNoteEntry, RelativeVaultPath, RenameNoteApplyOutput,
    RenameNoteDryRunOutput, SaveNoteOptions, SaveNoteOutput, ScannedEntry, StatsHistoryEntry,
    TextBundleExportOutput, VaultConfig, VaultSnippet, WorkspaceSession, append_activity_log,
    append_stats_history, block_rename_apply, block_rename_dry_run, build_note_markdown,
    delete_note_guarded, export_text_bundle, lint_vault_fix, list_note_history, list_recent_notes,
    load_vault_config, load_vault_snippets, load_vault_template, open_vault, open_vault_output,
    plan_daily_note, read_activity_log, read_note, read_note_history_revision, read_stats_history,
    read_workspace_session, record_recent_note, rename_apply_guarded, rename_dry_run,
    save_note_with_options, save_vault_config, save_vault_snippets, scan_vault_with_roots,
    section_rename_apply, section_rename_dry_run, tag_rename_apply, tag_rename_dry_run,
    write_frontmatter_field, write_workspace_session,
};
use tauri::AppHandle;

use crate::AppState;
use crate::authorization::{SensitiveOperation, require_sensitive_operation};
use crate::state::{active_session, lock_recover, use_headless_engine, write_recover};

use super::daemon::{
    bridge_health_report, bridge_reload_config, bridge_rename_apply, bridge_save_note,
};
use super::media::save_vault_asset;
use super::shared::{create_vault_watcher, parse_daemon_json};

#[tauri::command]
pub fn vault_open(
    app: AppHandle,
    state: tauri::State<AppState>,
    root_path: String,
) -> Result<OpenVaultOutput, String> {
    let _switch = crate::state::lock_recover(&state.vault_switch_lock, "vault switch");
    let _kernels = super::code_chunk::runtime::vault_transition_guard()?;
    let previous_vault = crate::state::read_recover(&state.session, "session")
        .as_ref()
        .map(|session| session.descriptor.id.clone());
    if let Some(id) = previous_vault {
        super::code_chunk::runtime::stop_vault_sessions(&id)?;
    }
    let path = std::path::Path::new(&root_path);
    if !path.exists() {
        std::fs::create_dir_all(path)
            .map_err(|error| format!("failed to create vault folder: {error}"))?;
    }
    super::backup::recover_interrupted_restore(path)
        .map_err(|error| format!("Failed to recover interrupted restore: {error}"))?;
    let session = open_vault(&root_path).map_err(|error| error.to_string())?;
    let output = open_vault_output(&session);
    let (watcher, watcher_generation) = create_vault_watcher(&app, &state, &session)?;
    {
        let mut session_guard = write_recover(&state.session, "session");
        *session_guard = Some(session);
        crate::state::reset_git_queue(&state);
        crate::state::reset_daemon_vault(&state);
        {
            let mut leases = crate::state::lock_recover(
                &state.live_collaboration_sessions,
                "collaboration leases",
            );
            for lease in leases.values() {
                lease
                    .relay_generation
                    .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
                lease
                    .relay_active
                    .store(false, std::sync::atomic::Ordering::Release);
            }
            leases.clear();
        }
        *lock_recover(&state.vault_watcher, "vault watcher") = Some(watcher);
        state
            .vault_watcher_generation
            .store(watcher_generation, std::sync::atomic::Ordering::Release);
    }
    Ok(output)
}

#[tauri::command]
pub fn vault_scan(state: tauri::State<AppState>) -> Result<Vec<ScannedEntry>, String> {
    let session = active_session(&state)?;
    let config = load_vault_config(session.root.root()).map_err(|error| error.to_string())?;
    scan_vault_with_roots(&session.root, &config.extra_roots).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_read_note(
    state: tauri::State<AppState>,
    path: String,
    expected_vault_id: Option<String>,
) -> Result<scriptor_vault::NoteDocument, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    let relative = RelativeVaultPath::parse(&path).map_err(|error| error.to_string())?;
    read_note(&session.descriptor.id, &session.root, &relative).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_save_note(
    state: tauri::State<AppState>,
    path: String,
    markdown: String,
    expected_content_hash: Option<String>,
    dry_run: Option<bool>,
    expected_vault_id: Option<String>,
) -> Result<SaveNoteOutput, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    super::collaboration_live::reject_if_live_owned(&state, &session.descriptor.id, &path)?;
    if use_headless_engine(&state) {
        let json = bridge_save_note(&state, path, markdown, expected_content_hash, dry_run)?;
        return parse_daemon_json(&json);
    }
    let relative = RelativeVaultPath::parse(&path).map_err(|error| error.to_string())?;
    save_note_with_options(
        &session.descriptor.id,
        &session.root,
        &relative,
        &markdown,
        expected_content_hash.as_deref(),
        SaveNoteOptions {
            dry_run: dry_run.unwrap_or(false),
        },
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_list_recent_notes(
    state: tauri::State<AppState>,
    expected_vault_id: String,
    limit: Option<u32>,
) -> Result<Vec<RecentNoteEntry>, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, Some(&expected_vault_id))?;
    list_recent_notes(&session.root, limit.unwrap_or(20) as usize)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_record_recent_note(
    state: tauri::State<AppState>,
    expected_vault_id: String,
    path: String,
) -> Result<Vec<RecentNoteEntry>, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, Some(&expected_vault_id))?;
    record_recent_note(&session.root, &path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_dry_run(
    state: tauri::State<AppState>,
    from_path: String,
    to_path: String,
    update_links: bool,
) -> Result<RenameNoteDryRunOutput, String> {
    let session = active_session(&state)?;
    let from = RelativeVaultPath::parse(&from_path).map_err(|error| error.to_string())?;
    let to = RelativeVaultPath::parse(&to_path).map_err(|error| error.to_string())?;
    rename_dry_run(
        &session.descriptor.id,
        &session.root,
        &from,
        &to,
        update_links,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_apply(
    state: tauri::State<AppState>,
    from_path: String,
    to_path: String,
    update_links: bool,
    expected_source_hash: Option<String>,
    expected_vault_id: Option<String>,
) -> Result<RenameNoteApplyOutput, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    if use_headless_engine(&state) {
        let json = bridge_rename_apply(
            &state,
            from_path,
            to_path,
            update_links,
            expected_source_hash,
        )?;
        return parse_daemon_json(&json);
    }
    let from = RelativeVaultPath::parse(&from_path).map_err(|error| error.to_string())?;
    let to = RelativeVaultPath::parse(&to_path).map_err(|error| error.to_string())?;
    rename_apply_guarded(
        &session.descriptor.id,
        &session.root,
        &from,
        &to,
        update_links,
        expected_source_hash.as_deref(),
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_tag_dry_run(
    state: tauri::State<AppState>,
    old_tag: String,
    new_tag: String,
) -> Result<LinkRewritePreview, String> {
    let session = active_session(&state)?;
    tag_rename_dry_run(&session.descriptor.id, &session.root, &old_tag, &new_tag)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_tag_apply(
    state: tauri::State<AppState>,
    old_tag: String,
    new_tag: String,
) -> Result<LinkRewriteApplyOutput, String> {
    let session = active_session(&state)?;
    tag_rename_apply(&session.descriptor.id, &session.root, &old_tag, &new_tag)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_section_dry_run(
    state: tauri::State<AppState>,
    note_path: String,
    old_section: String,
    new_section: String,
    update_heading: bool,
) -> Result<LinkRewritePreview, String> {
    let session = active_session(&state)?;
    let path = RelativeVaultPath::parse(&note_path).map_err(|error| error.to_string())?;
    section_rename_dry_run(
        &session.descriptor.id,
        &session.root,
        &path,
        &old_section,
        &new_section,
        update_heading,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_section_apply(
    state: tauri::State<AppState>,
    note_path: String,
    old_section: String,
    new_section: String,
    update_heading: bool,
) -> Result<LinkRewriteApplyOutput, String> {
    let session = active_session(&state)?;
    let path = RelativeVaultPath::parse(&note_path).map_err(|error| error.to_string())?;
    section_rename_apply(
        &session.descriptor.id,
        &session.root,
        &path,
        &old_section,
        &new_section,
        update_heading,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_block_dry_run(
    state: tauri::State<AppState>,
    note_path: String,
    old_block: String,
    new_block: String,
    update_anchor: bool,
) -> Result<LinkRewritePreview, String> {
    let session = active_session(&state)?;
    let path = RelativeVaultPath::parse(&note_path).map_err(|error| error.to_string())?;
    block_rename_dry_run(
        &session.descriptor.id,
        &session.root,
        &path,
        &old_block,
        &new_block,
        update_anchor,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_rename_block_apply(
    state: tauri::State<AppState>,
    note_path: String,
    old_block: String,
    new_block: String,
    update_anchor: bool,
) -> Result<LinkRewriteApplyOutput, String> {
    let session = active_session(&state)?;
    let path = RelativeVaultPath::parse(&note_path).map_err(|error| error.to_string())?;
    block_rename_apply(
        &session.descriptor.id,
        &session.root,
        &path,
        &old_block,
        &new_block,
        update_anchor,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_delete_note(
    state: tauri::State<AppState>,
    path: String,
    authorization_token: String,
    expected_content_hash: Option<String>,
    expected_vault_id: Option<String>,
) -> Result<DeleteNoteOutput, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    require_sensitive_operation(
        &state,
        &authorization_token,
        SensitiveOperation::DeleteNote,
        Some(&path),
        Some(&session.descriptor.id),
    )?;
    let relative = RelativeVaultPath::parse(&path).map_err(|error| error.to_string())?;
    delete_note_guarded(&session.root, &relative, expected_content_hash.as_deref())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_read_stats_history(
    state: tauri::State<AppState>,
) -> Result<Vec<StatsHistoryEntry>, String> {
    let session = active_session(&state)?;
    let config = load_vault_config(session.root.root()).map_err(|error| error.to_string())?;
    let path = config
        .writing_targets
        .history_path
        .as_deref()
        .unwrap_or(scriptor_vault::DEFAULT_STATS_HISTORY_PATH);
    read_stats_history(&session.root, path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_append_stats_history(
    state: tauri::State<AppState>,
    date: String,
    words: u32,
) -> Result<Vec<StatsHistoryEntry>, String> {
    let session = active_session(&state)?;
    let config = load_vault_config(session.root.root()).map_err(|error| error.to_string())?;
    let path = config
        .writing_targets
        .history_path
        .as_deref()
        .unwrap_or(scriptor_vault::DEFAULT_STATS_HISTORY_PATH);
    append_stats_history(&session.root, path, StatsHistoryEntry { date, words })
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_read_activity_log(
    state: tauri::State<AppState>,
    limit: Option<usize>,
) -> Result<Vec<ActivityLogEntry>, String> {
    let session = active_session(&state)?;
    read_activity_log(&session.root, limit.unwrap_or(100)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_append_activity_log(
    state: tauri::State<AppState>,
    id: String,
    ts: i64,
    kind: String,
    message: String,
    detail: Option<String>,
) -> Result<(), String> {
    let session = active_session(&state)?;
    append_activity_log(
        &session.root,
        ActivityLogEntry {
            id,
            ts,
            kind,
            message,
            detail,
        },
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_read_workspace_session(
    state: tauri::State<AppState>,
) -> Result<WorkspaceSession, String> {
    let session = active_session(&state)?;
    read_workspace_session(&session.root).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_save_workspace_session(
    state: tauri::State<AppState>,
    session: WorkspaceSession,
    expected_vault_id: Option<String>,
) -> Result<(), String> {
    let active = active_session(&state)?;
    validate_expected_vault(&active.descriptor.id, expected_vault_id.as_deref())?;
    write_workspace_session(&active.root, &session).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_frontmatter_set(
    state: tauri::State<AppState>,
    path: String,
    field: String,
    value: String,
    expected_content_hash: Option<String>,
    expected_vault_id: Option<String>,
) -> Result<FrontmatterFieldOutput, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    let relative = RelativeVaultPath::parse(&path).map_err(|error| error.to_string())?;
    write_frontmatter_field(
        &session.descriptor.id,
        &session.root,
        &relative,
        &field,
        &value,
        expected_content_hash.as_deref(),
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_textbundle_export(
    state: tauri::State<AppState>,
    note_path: String,
    output_path: String,
    expected_vault_id: String,
) -> Result<TextBundleExportOutput, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, Some(&expected_vault_id))?;
    let relative = RelativeVaultPath::parse(&note_path).map_err(|error| error.to_string())?;
    let destination = validate_textbundle_destination(&output_path)?;
    export_text_bundle(
        &session.descriptor.id,
        &session.root,
        &relative,
        &destination,
    )
    .map_err(|error| error.to_string())
}

/// The renderer supplies this path, so it is not vault-confined. Constrain it to
/// a TextPack archive in a directory that already exists, and never follow or
/// replace a symbolic link, a directory, or a file of another type.
fn validate_textbundle_destination(raw: &str) -> Result<std::path::PathBuf, String> {
    let path = std::path::Path::new(raw);
    let is_textpack = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("textpack"));
    if raw.len() > 4096
        || raw.chars().any(char::is_control)
        || !path.is_absolute()
        || !is_textpack
        || path
            .components()
            .any(|component| matches!(component, std::path::Component::ParentDir))
    {
        return Err("TextBundle export requires an absolute .textpack destination".into());
    }
    #[cfg(windows)]
    if path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.contains(':'))
    {
        return Err(
            "TextBundle destination must not contain a Windows alternate data stream".into(),
        );
    }
    let parent = path
        .parent()
        .ok_or("TextBundle export requires a destination folder")?;
    let parent = parent
        .canonicalize()
        .map_err(|_| "TextBundle destination folder does not exist".to_string())?;
    if !parent.is_dir() {
        return Err("TextBundle destination folder does not exist".into());
    }
    let file_name = path
        .file_name()
        .ok_or("TextBundle export requires a destination file name")?;
    let destination = parent.join(file_name);
    match std::fs::symlink_metadata(&destination) {
        Ok(metadata) if !metadata.file_type().is_file() => {
            Err("TextBundle destination must be a regular file".into())
        }
        Ok(_) => Ok(destination),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(destination),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn vault_save_asset(
    state: tauri::State<AppState>,
    relative_path: String,
    bytes: Vec<u8>,
    require_missing: Option<bool>,
    expected_text: Option<String>,
    expected_vault_id: Option<String>,
) -> Result<String, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    save_vault_asset(
        &session.root,
        &relative_path,
        &bytes,
        require_missing.unwrap_or(false),
        expected_text.as_deref(),
    )
}

#[tauri::command]
pub fn vault_load_config(
    state: tauri::State<AppState>,
    expected_vault_id: Option<String>,
) -> Result<VaultConfig, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    load_vault_config(session.root.root()).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_save_snippets(
    state: tauri::State<AppState>,
    snippets: Vec<VaultSnippet>,
    expected_vault_id: Option<String>,
) -> Result<(), String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    save_vault_snippets(session.root.root(), &snippets).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_load_template(
    state: tauri::State<AppState>,
    template_path: String,
) -> Result<String, String> {
    let session = active_session(&state)?;
    let config = load_vault_config(session.root.root()).map_err(|error| error.to_string())?;
    load_vault_template(
        session.root.root(),
        &config.templates_directory,
        &template_path,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_build_note_markdown(
    title: String,
    note_type: Option<String>,
    template_body: Option<String>,
) -> String {
    build_note_markdown(&title, note_type.as_deref(), template_body.as_deref())
}

#[tauri::command]
pub fn vault_load_snippets(
    state: tauri::State<AppState>,
    expected_vault_id: String,
) -> Result<Vec<VaultSnippet>, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, Some(&expected_vault_id))?;
    load_vault_snippets(session.root.root()).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_save_config_cmd(
    state: tauri::State<AppState>,
    config: VaultConfig,
    expected_vault_id: Option<String>,
) -> Result<(), String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    save_vault_config(session.root.root(), &config).map_err(|error| error.to_string())?;
    if use_headless_engine(&state) {
        bridge_reload_config(&state)?;
    }
    Ok(())
}

#[tauri::command]
pub fn vault_plan_daily_note(
    state: tauri::State<AppState>,
    date: Option<String>,
) -> Result<DailyNotePlan, String> {
    let session = active_session(&state)?;
    let parsed = date.and_then(|value| NaiveDate::parse_from_str(&value, "%Y-%m-%d").ok());
    plan_daily_note(session.root.root(), parsed).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_list_view_notes(
    state: tauri::State<AppState>,
    filter_json: String,
    after_path: Option<String>,
    page_size: Option<usize>,
    expected_vault_id: Option<String>,
) -> Result<Vec<ViewNoteHit>, String> {
    let session = active_session(&state)?;
    super::vault::validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    let cache = open_cache_for_session(&session).map_err(|error| error.to_string())?;
    match page_size {
        Some(size) => {
            list_view_notes_page(&cache, &session, &filter_json, after_path.as_deref(), size)
                .map_err(|error| error.to_string())
        }
        None if after_path.is_none() => {
            list_view_notes(&cache, &session, &filter_json).map_err(|error| error.to_string())
        }
        None => Err("database view cursor requires a page size".into()),
    }
}

#[tauri::command]
pub fn vault_lint_fix(
    state: tauri::State<AppState>,
    authorization_token: String,
) -> Result<LintApplyOutput, String> {
    let session = active_session(&state)?;
    require_sensitive_operation(
        &state,
        &authorization_token,
        SensitiveOperation::ApplyBulkFix,
        Some(&session.descriptor.id),
        Some(&session.descriptor.id),
    )?;
    let rules = vec![
        RULE_MISSING_HEADING.to_string(),
        RULE_STALE_DEFINITIONS.to_string(),
    ];
    let output = lint_vault_fix(&session.descriptor.id, &session.root, &rules)
        .map_err(|error| error.to_string())?;
    if !output.fixed_paths.is_empty() {
        incremental_notes_index(&session, &output.fixed_paths, &[])
            .map_err(|error| error.to_string())?;
    }
    Ok(output)
}

#[tauri::command]
pub fn vault_health(state: tauri::State<AppState>) -> Result<String, String> {
    let session = active_session(&state)?;
    if use_headless_engine(&state) {
        return bridge_health_report(&state);
    }
    let cache = open_cache_for_session(&session).map_err(|error| error.to_string())?;
    health_report_json(&cache, &session).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_list_note_history(
    state: tauri::State<AppState>,
    path: String,
    expected_vault_id: Option<String>,
) -> Result<Vec<NoteHistoryEntry>, String> {
    let session = active_session(&state)?;
    validate_expected_vault(&session.descriptor.id, expected_vault_id.as_deref())?;
    list_note_history(&session.root, &path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_read_note_history_revision(
    state: tauri::State<AppState>,
    path: String,
    revision_id: String,
    expected_vault_id: String,
) -> Result<String, String> {
    let session = active_session(&state)?;
    // A missing origin is no longer a permitted preview; deny stale A-to-B reads.
    validate_expected_vault(&session.descriptor.id, Some(&expected_vault_id))?;
    read_note_history_revision(&session.root, &path, &revision_id)
        .map_err(|error| error.to_string())
}

// Backup create/list/restore/delete commands live in `commands::backup`, which
// enforces symlink-safe, transactional restore; see lib.rs's command registry.

#[tauri::command]
pub fn vault_detect_obsidian(obsidian_path: String) -> bool {
    scriptor_vault::detect_obsidian_vault(std::path::Path::new(&obsidian_path))
}

#[tauri::command]
pub fn vault_import_obsidian(
    state: tauri::State<AppState>,
    obsidian_path: String,
    convert_wikilinks: Option<bool>,
    import_attachments: Option<bool>,
    preserve_frontmatter: Option<bool>,
    expected_vault_id: String,
    authorization_token: String,
) -> Result<ImportResult, String> {
    let session = active_session(&state)?;
    // Check the initiating vault before consuming authorization or writing files.
    validate_expected_vault(&session.descriptor.id, Some(&expected_vault_id))?;
    require_sensitive_operation(
        &state,
        &authorization_token,
        SensitiveOperation::ImportVault,
        Some(&obsidian_path),
        Some(&session.descriptor.id),
    )?;
    let options = ImportObsidianOptions {
        convert_wikilinks: convert_wikilinks.unwrap_or(true),
        import_attachments: import_attachments.unwrap_or(true),
        preserve_frontmatter: preserve_frontmatter.unwrap_or(true),
    };
    scriptor_vault::import_obsidian_vault(
        &session.descriptor.id,
        &session.root,
        std::path::Path::new(&obsidian_path),
        &options,
    )
    .map_err(|error| error.to_string())
}

/// Export the full activity log as a string in the requested format.
///
/// `format` accepts `"json"` (default) or `"csv"`.
#[tauri::command]
pub fn vault_export_audit_log(
    state: tauri::State<AppState>,
    format: Option<String>,
) -> Result<String, String> {
    let session = active_session(&state)?;
    // Read all entries (cap at 10_000 to bound memory).
    let entries = read_activity_log(&session.root, 10_000).map_err(|error| error.to_string())?;

    match format.as_deref().unwrap_or("json") {
        "csv" => {
            let mut out = String::from("id,ts,kind,message,detail\n");
            for entry in &entries {
                out.push_str(&format!(
                    "{},\"{}\",{},{},{}\n",
                    csv_field(&entry.id.to_string()),
                    entry.ts,
                    csv_field(&entry.kind.to_string()),
                    csv_field(&entry.message),
                    csv_field(entry.detail.as_deref().unwrap_or("")),
                ));
            }
            Ok(out)
        }
        _ => serde_json::to_string_pretty(&entries).map_err(|e| e.to_string()),
    }
}

/// Quote every field and neutralize spreadsheet formula triggers (CWE-1236).
fn csv_field(value: &str) -> String {
    let escaped = value.replace('"', "\"\"");
    if escaped.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("\"'{escaped}\"")
    } else {
        format!("\"{escaped}\"")
    }
}

pub(crate) fn validate_expected_vault(
    active_vault_id: &str,
    expected_vault_id: Option<&str>,
) -> Result<(), String> {
    if let Some(expected) = expected_vault_id
        && active_vault_id != expected
    {
        return Err(format!(
            "stale save target: note belongs to vault '{expected}', but active vault is '{active_vault_id}'"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{csv_field, validate_expected_vault, validate_textbundle_destination};

    #[test]
    fn validate_expected_vault_accepts_matching_and_none() {
        assert!(validate_expected_vault("vault-1", None).is_ok());
        assert!(validate_expected_vault("vault-1", Some("vault-1")).is_ok());
    }

    #[test]
    fn validate_expected_vault_rejects_mismatched_vault_id() {
        let err = validate_expected_vault("vault-1", Some("vault-2")).unwrap_err();
        assert!(err.contains("stale save target"));
        assert!(err.contains("vault-2"));
        assert!(err.contains("vault-1"));
    }

    #[test]
    fn textbundle_destination_accepts_only_new_or_regular_textpack_files() {
        let dir = tempfile::tempdir().unwrap();
        let ok = dir.path().join("note.textpack");
        assert!(validate_textbundle_destination(ok.to_str().unwrap()).is_ok());
        std::fs::write(&ok, "x").unwrap();
        assert!(validate_textbundle_destination(ok.to_str().unwrap()).is_ok());

        let wrong_ext = dir.path().join("note.zip");
        let missing_parent = dir.path().join("missing").join("note.textpack");
        let dotdot = format!("{}/sub/../note.textpack", dir.path().display());
        let as_dir = dir.path().join("folder.textpack");
        std::fs::create_dir(&as_dir).unwrap();
        for bad in [
            wrong_ext.to_str().unwrap(),
            missing_parent.to_str().unwrap(),
            dotdot.as_str(),
            as_dir.to_str().unwrap(),
            "relative/note.textpack",
            "note.textpack",
        ] {
            assert!(validate_textbundle_destination(bad).is_err(), "{bad}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn textbundle_destination_refuses_symlinks() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("victim.txt");
        std::fs::write(&target, "keep").unwrap();
        let link = dir.path().join("link.textpack");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert!(validate_textbundle_destination(link.to_str().unwrap()).is_err());
    }

    #[test]
    fn csv_field_quotes_and_neutralizes_formula_prefixes() {
        assert_eq!(csv_field("plain"), "\"plain\"");
        assert_eq!(csv_field("say \"hi\""), "\"say \"\"hi\"\"\"");
        for trigger in ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"] {
            let out = csv_field(trigger);
            assert!(out.starts_with("\"'"), "{trigger:?} -> {out:?}");
        }
    }
}
