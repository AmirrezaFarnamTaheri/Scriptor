mod authorization;
mod commands;
mod platform;
mod reader_protocol;
mod state;

pub use state::AppState;

use authorization::authorize_sensitive_operation;

use commands::backup::{
    vault_create_backup, vault_delete_backup, vault_list_backups, vault_restore_backup,
};
use commands::canvas::{
    canvas_apply_template, canvas_hit_test, canvas_list_documents,
    canvas_list_template_checkpoints, canvas_list_templates, canvas_load_document,
    canvas_query_blocks, canvas_render_svg, canvas_restore_template, canvas_save_document,
    canvas_snapshot, canvas_template_dry_run,
};
use commands::code_chunk::code_chunk_run;
use commands::code_chunk::runtime::{
    runtime_kernel_run, runtime_kernel_start, runtime_kernel_status, runtime_kernel_stop,
};
use commands::collaboration::{
    collaboration_connect, collaboration_disconnect, collaboration_get_account,
    collaboration_poll_read, collaboration_poll_start, collaboration_poll_stop, collaboration_read,
    collaboration_write,
};
use commands::collaboration_live::{
    collaboration_live_append, collaboration_live_pending, collaboration_live_project,
    collaboration_live_public_key, collaboration_live_start, collaboration_live_stop,
};
use commands::collaboration_live_relay::{
    collaboration_live_connect, collaboration_live_disconnect, collaboration_live_selection,
    collaboration_live_take_remote,
};
use commands::daemon::{
    daemon_backlinks, daemon_endpoint, daemon_export_cancel, daemon_export_job_status,
    daemon_export_run_markdown, daemon_export_run_note, daemon_export_start_note,
    daemon_git_status, daemon_graph, daemon_health_diagnostics, daemon_health_report,
    daemon_list_note_summaries, daemon_open_vault, daemon_ping, daemon_rebuild_index,
    daemon_reload_config, daemon_rename_apply, daemon_save_note, daemon_search, daemon_start,
    daemon_update_note_index,
};
use commands::export::{
    export_cancel, export_discover, export_run_markdown, export_run_note, export_start_note,
    pdf_translate,
};
use commands::export_pdf::{export_pdf_inprocess, export_pdf_licenses};
use commands::git::{
    git_apply_merged_conflict_cmd, git_commit_cmd, git_pull_cmd, git_push_cmd,
    git_read_conflict_markers_cmd, git_resolve_conflict_cmd, git_show_head_file_cmd,
    git_show_merge_base_file_cmd, git_status_cmd,
};
use commands::google_calendar::{
    google_calendar_apply_task_sync, google_calendar_complete_task, google_calendar_create_task,
    google_calendar_delete_task, google_calendar_disconnect, google_calendar_get_authed_email,
    google_calendar_list_calendars, google_calendar_list_events, google_calendar_list_task_lists,
    google_calendar_list_tasks, google_calendar_start_auth, google_calendar_update_task,
    google_gmail_disconnect, google_gmail_get_authed_email, google_gmail_get_message,
    google_gmail_list_messages, google_gmail_list_messages_page, google_gmail_modify_message,
    google_gmail_send_message, google_gmail_start_auth, google_gmail_trash_message,
};
use commands::google_calendar::{google_planner_write_event, google_planner_write_task};
use commands::health_repair::{
    health_repair_apply, health_repair_plan, health_repair_receipts, health_repair_restore,
};
use commands::history::vault_restore_note_history_revision;
use commands::indexer::indexer_asset_usage;
use commands::indexer::{
    indexer_apply_filesystem_changes, indexer_backlinks, indexer_batch_note_meta,
    indexer_evaluate_view, indexer_execute_dql, indexer_graph, indexer_health_diagnostics,
    indexer_kanban_board, indexer_kanban_move_card, indexer_list_bibliography,
    indexer_list_dead_ends, indexer_list_inbox, indexer_list_note_summaries, indexer_list_orphans,
    indexer_list_recent_files, indexer_list_tags, indexer_list_unresolved_targets,
    indexer_notes_for_tag, indexer_query_tasks, indexer_rebuild, indexer_record_recent_access,
    indexer_resolve_wikilink, indexer_search, indexer_sync_note_tasks, indexer_traverse_graph,
    indexer_update_note, indexer_update_task,
};
use commands::latex::{latex_cancel_compile, latex_compile, latex_discover_tectonic};
use commands::overleaf::{overleaf_push, overleaf_read};
use commands::plugin_state::{
    plugin_state_get, plugin_state_set_enabled, plugin_state_set_setting,
};
use commands::publish::{vault_publish_apply_starlight, vault_publish_plan_starlight};
use commands::publishing::{
    publishing_build_site, publishing_cancel_job, publishing_configure_domain,
    publishing_deploy_site,
};
use commands::reader::{
    reader_load_annotations, reader_read_document, reader_save_annotations, reader_viewer_location,
};
use commands::research_capture::{
    capture_extract_preview, reference_usage_preview, zotero_import_preview,
};
use commands::resources::{
    resource_apply_plan, resource_create_dedup_plan, resource_create_plan, resource_inventory,
};
use commands::semantic::{
    semantic_delete_api_key, semantic_inspect, semantic_search, semantic_set_api_key, semantic_sync,
};
use commands::source_files::{source_file_create, source_file_read, source_file_save};
use commands::system::{
    ai_provider_delete_api_key, ai_provider_has_api_key, ai_provider_propose_draft,
    ai_provider_set_api_key, copy_text_to_clipboard, diagnostics_append_event,
    diagnostics_export_support_bundle, health_check, plantuml_render, set_headless_engine,
    system_info,
};
use commands::vault::{
    vault_append_activity_log, vault_append_stats_history, vault_build_note_markdown,
    vault_delete_note, vault_detect_obsidian, vault_export_audit_log, vault_frontmatter_set,
    vault_health, vault_import_obsidian, vault_lint_fix, vault_list_note_history,
    vault_list_recent_notes, vault_list_view_notes, vault_load_config, vault_load_snippets,
    vault_load_template, vault_open, vault_plan_daily_note, vault_read_activity_log,
    vault_read_note, vault_read_note_history_revision, vault_read_stats_history,
    vault_read_workspace_session, vault_record_recent_note, vault_rename_apply,
    vault_rename_block_apply, vault_rename_block_dry_run, vault_rename_dry_run,
    vault_rename_section_apply, vault_rename_section_dry_run, vault_rename_tag_apply,
    vault_rename_tag_dry_run, vault_save_asset, vault_save_config_cmd, vault_save_note,
    vault_save_snippets, vault_save_workspace_session, vault_scan, vault_textbundle_export,
};
use serde::Serialize;
use tauri::Emitter;

#[derive(Debug, Clone, Serialize)]
struct DaemonConfigReloadedEvent {
    json: String,
    generation: u64,
}

#[derive(Debug, Clone, Serialize)]
struct DaemonResyncRequiredEvent {
    reason: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = scriptor_system_bridge::observability::init_observability("desktop");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_deep_link::init())
        .register_uri_scheme_protocol("reader", |_context, request| {
            reader_protocol::respond(&request)
        })
        .setup(|app| {
            platform::setup(app)?;
            let handle = app.handle().clone();
            scriptor_daemon::register_rpc_event_handler(move |event| match event.payload {
                scriptor_ipc::RpcEventPayload::ConfigReloaded { json, generation } => {
                    let _ = handle.emit(
                        "daemon:config-reloaded",
                        DaemonConfigReloadedEvent { json, generation },
                    );
                }
                scriptor_ipc::RpcEventPayload::ResyncRequired { reason } => {
                    let _ = handle.emit(
                        "daemon:resync-required",
                        DaemonResyncRequiredEvent { reason },
                    );
                }
            });
            Ok(())
        })
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            health_check,
            authorize_sensitive_operation,
            set_headless_engine,
            copy_text_to_clipboard,
            plantuml_render,
            vault_save_asset,
            vault_open,
            vault_scan,
            vault_read_note,
            vault_save_note,
            vault_list_recent_notes,
            vault_record_recent_note,
            vault_delete_note,
            vault_rename_dry_run,
            vault_rename_apply,
            vault_rename_tag_dry_run,
            vault_rename_tag_apply,
            vault_rename_section_dry_run,
            vault_rename_section_apply,
            vault_rename_block_dry_run,
            vault_rename_block_apply,
            vault_lint_fix,
            vault_load_config,
            vault_load_snippets,
            vault_save_snippets,
            vault_load_template,
            vault_build_note_markdown,
            vault_save_config_cmd,
            vault_plan_daily_note,
            indexer_rebuild,
            indexer_update_note,
            indexer_apply_filesystem_changes,
            indexer_search,
            indexer_list_tags,
            indexer_notes_for_tag,
            indexer_resolve_wikilink,
            indexer_list_recent_files,
            indexer_record_recent_access,
            indexer_list_orphans,
            indexer_list_inbox,
            indexer_list_note_summaries,
            indexer_list_dead_ends,
            indexer_list_unresolved_targets,
            indexer_batch_note_meta,
            indexer_evaluate_view,
            vault_list_view_notes,
            indexer_list_bibliography,
            indexer_backlinks,
            indexer_graph,
            semantic_search,
            semantic_sync,
            indexer_asset_usage,
            semantic_inspect,
            capture_extract_preview,
            zotero_import_preview,
            reference_usage_preview,
            publishing_build_site,
            publishing_deploy_site,
            publishing_cancel_job,
            publishing_configure_domain,
            semantic_set_api_key,
            semantic_delete_api_key,
            export_discover,
            export_pdf_inprocess,
            export_pdf_licenses,
            source_file_read,
            source_file_save,
            source_file_create,
            overleaf_read,
            overleaf_push,
            health_repair_plan,
            health_repair_apply,
            health_repair_restore,
            health_repair_receipts,
            collaboration_live_start,
            collaboration_live_append,
            collaboration_live_pending,
            collaboration_live_project,
            collaboration_live_public_key,
            collaboration_live_connect,
            collaboration_live_disconnect,
            collaboration_live_selection,
            collaboration_live_take_remote,
            collaboration_live_stop,
            collaboration_poll_start,
            collaboration_poll_read,
            collaboration_poll_stop,
            export_run_note,
            export_run_markdown,
            export_start_note,
            export_cancel,
            pdf_translate,
            git_status_cmd,
            git_commit_cmd,
            git_pull_cmd,
            git_push_cmd,
            git_resolve_conflict_cmd,
            git_apply_merged_conflict_cmd,
            git_read_conflict_markers_cmd,
            git_show_merge_base_file_cmd,
            git_show_head_file_cmd,
            vault_frontmatter_set,
            vault_textbundle_export,
            indexer_traverse_graph,
            indexer_execute_dql,
            vault_read_stats_history,
            vault_append_stats_history,
            vault_read_activity_log,
            vault_append_activity_log,
            vault_read_workspace_session,
            vault_save_workspace_session,
            vault_list_note_history,
            vault_read_note_history_revision,
            vault_restore_note_history_revision,
            indexer_health_diagnostics,
            vault_health,
            vault_create_backup,
            vault_list_backups,
            vault_restore_backup,
            vault_delete_backup,
            vault_detect_obsidian,
            vault_import_obsidian,
            diagnostics_append_event,
            diagnostics_export_support_bundle,
            ai_provider_has_api_key,
            ai_provider_set_api_key,
            ai_provider_delete_api_key,
            ai_provider_propose_draft,
            canvas_hit_test,
            canvas_render_svg,
            canvas_template_dry_run,
            canvas_apply_template,
            canvas_restore_template,
            canvas_query_blocks,
            canvas_list_templates,
            canvas_snapshot,
            canvas_save_document,
            canvas_load_document,
            canvas_list_documents,
            canvas_list_template_checkpoints,
            code_chunk_run,
            runtime_kernel_start,
            runtime_kernel_run,
            runtime_kernel_status,
            runtime_kernel_stop,
            vault_publish_plan_starlight,
            vault_publish_apply_starlight,
            latex_discover_tectonic,
            latex_compile,
            latex_cancel_compile,
            daemon_ping,
            daemon_endpoint,
            daemon_start,
            daemon_open_vault,
            daemon_health_diagnostics,
            daemon_health_report,
            daemon_rebuild_index,
            daemon_search,
            daemon_list_note_summaries,
            daemon_backlinks,
            daemon_graph,
            daemon_git_status,
            daemon_save_note,
            daemon_update_note_index,
            daemon_rename_apply,
            daemon_export_run_note,
            daemon_export_run_markdown,
            daemon_export_start_note,
            daemon_export_job_status,
            daemon_export_cancel,
            daemon_reload_config,
            resource_inventory,
            resource_create_plan,
            resource_create_dedup_plan,
            resource_apply_plan,
            system_info,
            vault_export_audit_log,
            google_calendar_start_auth,
            google_planner_write_event,
            google_planner_write_task,
            collaboration_connect,
            collaboration_disconnect,
            collaboration_get_account,
            collaboration_read,
            collaboration_write,
            google_gmail_start_auth,
            google_gmail_disconnect,
            google_gmail_get_authed_email,
            google_gmail_list_messages,
            google_gmail_list_messages_page,
            google_gmail_get_message,
            google_gmail_modify_message,
            google_gmail_trash_message,
            google_gmail_send_message,
            google_calendar_disconnect,
            google_calendar_list_events,
            google_calendar_list_calendars,
            google_calendar_list_task_lists,
            google_calendar_list_tasks,
            google_calendar_get_authed_email,
            google_calendar_apply_task_sync,
            google_calendar_create_task,
            google_calendar_update_task,
            google_calendar_complete_task,
            google_calendar_delete_task,
            indexer_query_tasks,
            indexer_update_task,
            indexer_sync_note_tasks,
            indexer_kanban_board,
            indexer_kanban_move_card,
            reader_read_document,
            reader_viewer_location,
            reader_load_annotations,
            reader_save_annotations,
            plugin_state_get,
            plugin_state_set_enabled,
            plugin_state_set_setting,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Scriptor desktop");
}
