use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use uuid::Uuid;

const GRANT_TTL: Duration = Duration::from_secs(60);
const MAX_GRANTS: usize = 64;
/// Google connection grants skip the native dialog (the browser consent page is
/// the confirmation), so cap how often a renderer can start those flows.
const GOOGLE_CONSENT_WINDOW_MS: u64 = 60_000;
const GOOGLE_CONSENT_MAX_PER_WINDOW: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SensitiveOperation {
    AiNetworkRequest,
    CodeExecution,
    ApplyBulkFix,
    ApplyGitConflict,
    CreateBackup,
    DaemonControl,
    DeleteBackup,
    DeleteNote,
    GitPull,
    GitPush,
    GoogleCalendarAuth,
    GoogleCalendarWrite,
    GoogleCalendarDisconnect,
    GoogleDriveAuth,
    GoogleDriveRead,
    GoogleDriveWrite,
    GoogleGmailAuth,
    GoogleGmailDisconnect,
    GoogleGmailWrite,
    GoogleGmailSend,
    GoogleTaskWrite,
    KeychainDelete,
    ImportVault,
    KeychainWrite,
    LatexCompilation,
    LiveCollaborationStart,
    LiveCollaborationConnect,
    PdfTranslation,
    PlantUmlExecution,
    PublishSite,
    PublishBuild,
    PublishDeploy,
    ResourceSync,
    RestoreBackup,
    RestoreHistory,
    WebClip,
    ZoteroRead,
}

impl SensitiveOperation {
    pub fn is_vault_bound(self) -> bool {
        matches!(
            self,
            Self::ApplyBulkFix
                | Self::ApplyGitConflict
                | Self::CodeExecution
                | Self::CreateBackup
                | Self::DeleteBackup
                | Self::DeleteNote
                | Self::GitPull
                | Self::GitPush
                | Self::ImportVault
                | Self::LatexCompilation
                | Self::LiveCollaborationStart
                | Self::LiveCollaborationConnect
                | Self::PdfTranslation
                | Self::PublishSite
                | Self::RestoreBackup
                | Self::RestoreHistory
                | Self::GoogleDriveRead
                | Self::GoogleDriveWrite
                | Self::PublishBuild
                | Self::PublishDeploy
        )
    }

    /// Starting a Google connection already requires explicit account and scope
    /// consent in the system browser. Avoid a redundant native "Approve once"
    /// modal before opening that browser, but still issue a one-time scoped grant.
    /// Local writes, disconnects and all other sensitive actions retain approval.
    pub fn uses_google_browser_consent(self) -> bool {
        matches!(
            self,
            Self::GoogleCalendarAuth | Self::GoogleDriveAuth | Self::GoogleGmailAuth
        )
    }

    fn title(self) -> &'static str {
        match self {
            Self::GoogleDriveAuth => "Connect a Google Drive collaboration account",
            Self::GoogleDriveRead => "Read the selected Google Drive collaboration folder",
            Self::GoogleDriveWrite => "Share the reviewed collaboration change with Google Drive",
            Self::AiNetworkRequest => "Send note content to an AI provider",
            Self::ApplyBulkFix => "Apply automated fixes across the current vault",
            Self::ApplyGitConflict => "Replace a conflicted file with merged content",
            Self::CodeExecution => "Run code from the current vault",
            Self::CreateBackup => "Create a recovery backup",
            Self::DaemonControl => "Start the Scriptor background daemon",
            Self::DeleteBackup => "Delete a content snapshot",
            Self::DeleteNote => "Delete a note from the current vault",
            Self::GitPull => "Pull remote Git changes",
            Self::GitPush => "Push local Git commits",
            Self::GoogleCalendarAuth => "Connect your Google account",
            Self::GoogleCalendarWrite => "Modify the reviewed Google Calendar event",
            Self::GoogleCalendarDisconnect => "Disconnect your Google account",
            Self::GoogleGmailAuth => "Connect Gmail manager",
            Self::GoogleGmailDisconnect => "Disconnect Gmail manager",
            Self::GoogleGmailWrite => "Modify Gmail messages",
            Self::GoogleGmailSend => "Send an email through Gmail",
            Self::GoogleTaskWrite => "Modify Google Tasks",
            Self::ImportVault => "Import content into the current vault",
            Self::KeychainDelete => "Delete the saved AI provider credential",
            Self::KeychainWrite => "Store an AI provider credential",
            Self::LatexCompilation => "Compile a LaTeX document with Tectonic",
            Self::LiveCollaborationStart => "Enable local collaborative editing for this note",
            Self::LiveCollaborationConnect => {
                "Connect this note to an authenticated collaboration relay"
            }
            Self::PdfTranslation => "Run the configured PDF translation tool",
            Self::PlantUmlExecution => "Run a local PlantUML renderer",
            Self::PublishSite => "Publish this vault as a site",
            Self::PublishBuild => "Build the reviewed local site",
            Self::PublishDeploy => "Deploy the reviewed site or configure its domain",
            Self::ResourceSync => "Apply the reviewed agent resource sync plan",
            Self::RestoreBackup => "Replace vault contents from a snapshot",
            Self::RestoreHistory => "Replace a note with a historical revision",
            Self::WebClip => "Preview content from this web page",
            Self::ZoteroRead => "Preview your Zotero library",
        }
    }

    fn impact(self) -> &'static str {
        match self {
            Self::PublishBuild => {
                "The selected managed site project will run its build through the process broker. It may install locked dependencies and download packages; output is bounded and cancellable."
            }
            Self::PublishDeploy => {
                "The reviewed built site will be uploaded to the selected Cloudflare Pages project, or the selected custom domain will be attached to that project. This changes the configured external resource."
            }
            Self::WebClip => {
                "The selected public HTTPS page will be fetched for a bounded local preview. No note is written until you review and save it."
            }
            Self::ZoteroRead => {
                "The provided read key will fetch a bounded page of reference metadata from the official Zotero API. No library item is changed; import requires a separate local review."
            }
            Self::GoogleCalendarWrite => {
                "The selected event will be created or updated in Google Calendar after the reviewed change and revision check. No other calendar event is changed."
            }
            Self::GoogleDriveAuth => {
                "Google Drive access is requested in your browser. Credentials stay in the operating-system keychain. Scriptor confines collaboration requests to the folder you approve."
            }
            Self::GoogleDriveRead => {
                "Bounded collaboration records in the selected shared folder will be downloaded. They remain untrusted until validated."
            }
            Self::GoogleDriveWrite => {
                "The reviewed note change will be uploaded as an immutable collaboration record visible to people with access to the shared folder."
            }
            Self::AiNetworkRequest => {
                "The selected note content and instruction will be sent to the configured endpoint."
            }
            Self::ApplyBulkFix => {
                "Automated lint repairs can modify multiple notes in the current vault."
            }
            Self::ApplyGitConflict => {
                "The selected conflicted file will be replaced with the merged content."
            }
            Self::CreateBackup => "Vault content will be copied to the selected backup location.",
            Self::CodeExecution => {
                "Code can read or modify files available to your user account. Continue only for a trusted vault."
            }
            Self::DaemonControl => {
                "A background process will be started for this application session."
            }
            Self::DeleteBackup => "This removes a local recovery snapshot and cannot be undone.",
            Self::DeleteNote => {
                "The selected note will be deleted from disk and cannot be undone outside recovery/history tools."
            }
            Self::GitPull => "Remote changes can modify files in the current vault.",
            Self::GitPush => "Local commits will be sent to the configured remote repository.",
            Self::GoogleCalendarAuth => {
                "Scriptor will open your browser to sign in to Google and store the resulting access tokens in the operating-system keychain."
            }
            Self::GoogleCalendarDisconnect => {
                "Scriptor will remove this service's saved Google credentials from the operating-system keychain on this device. It does not revoke the Google account grant; manage third-party access in your Google account settings."
            }
            Self::GoogleGmailAuth => {
                "Scriptor will open your browser to grant Gmail manager access. It stores resulting access tokens in the operating-system keychain and never receives your Google password."
            }
            Self::GoogleGmailDisconnect => {
                "Scriptor will remove this device's saved Gmail credentials from the operating-system keychain. It does not revoke the Google account grant; Calendar and Tasks remain connected."
            }
            Self::GoogleGmailWrite => {
                "The selected Gmail messages will be updated, archived, moved, marked read or unread, or moved to trash on your behalf."
            }
            Self::GoogleGmailSend => {
                "The composed email and its recipients will be sent through your connected Gmail account."
            }
            Self::GoogleTaskWrite => {
                "The selected task change will be sent to Google Tasks on your behalf."
            }
            Self::ImportVault => {
                "Files from the selected source will be copied and transformed inside the current vault."
            }
            Self::KeychainDelete => {
                "The credential will be removed from the operating-system keychain."
            }
            Self::KeychainWrite => {
                "The credential will be stored in the operating-system keychain."
            }
            Self::LatexCompilation => {
                "The Tectonic engine will read the selected LaTeX source, write PDF output, and may download TeX packages over the network."
            }
            Self::LiveCollaborationStart => {
                "A vault-private durable journal will store updates for this specific note and collaboration room. No network connection starts until you separately enable a trusted relay."
            }
            Self::LiveCollaborationConnect => {
                "The selected note's updates, live cursor, selection and collaboration metadata will be sent over TLS to the approved WSS relay and its room members. The relay can access document content; this is not end-to-end encryption. Only this note, room and endpoint are approved."
            }
            Self::PdfTranslation => {
                "An external executable will read the selected PDF and write translated output."
            }
            Self::PlantUmlExecution => "A local external renderer will process the diagram source.",
            Self::PublishSite => {
                "The reviewed, frontmatter-opted-in notes will be written to local site files. Any selected managed orphan deletions will also be applied."
            }
            Self::ResourceSync => {
                "The approved plan can install or update agent resources across the selected applications. Existing destinations are quarantined before replacement and every result is hash-verified."
            }
            Self::RestoreBackup => {
                "Current vault content will be replaced. A rollback copy is created before promotion."
            }
            Self::RestoreHistory => {
                "The current note content will be replaced after an optimistic-concurrency check."
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthorizationGrant {
    pub token: String,
    pub operation: SensitiveOperation,
    pub scope: Option<String>,
    pub expires_at_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vault_id: Option<String>,
}

#[derive(Debug, Clone)]
struct StoredGrant {
    operation: SensitiveOperation,
    scope: Option<String>,
    vault_id: Option<String>,
    expires_at_ms: u64,
}

#[derive(Default)]
pub struct AuthorizationBroker {
    grants: Mutex<HashMap<String, StoredGrant>>,
    google_consent_starts: Mutex<HashMap<SensitiveOperation, Vec<u64>>>,
}

impl AuthorizationBroker {
    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            .try_into()
            .unwrap_or(u64::MAX)
    }

    fn lock_grants(&self) -> std::sync::MutexGuard<'_, HashMap<String, StoredGrant>> {
        match self.grants.lock() {
            Ok(guard) => guard,
            Err(poisoned) => {
                tracing::error!("recovering poisoned authorization grant store");
                self.grants.clear_poison();
                poisoned.into_inner()
            }
        }
    }

    pub fn issue(
        &self,
        operation: SensitiveOperation,
        scope: Option<String>,
        vault_id: Option<String>,
    ) -> Result<AuthorizationGrant, String> {
        let now = Self::now_ms();
        let expires_at_ms = now.saturating_add(GRANT_TTL.as_millis() as u64);
        if operation.uses_google_browser_consent() {
            let mut starts = self
                .google_consent_starts
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let recent = starts.entry(operation).or_default();
            recent.retain(|at| now.saturating_sub(*at) < GOOGLE_CONSENT_WINDOW_MS);
            if recent.len() >= GOOGLE_CONSENT_MAX_PER_WINDOW {
                return Err(
                    "too many Google connection attempts; wait a minute and try again".into(),
                );
            }
            recent.push(now);
        }
        let token = Uuid::new_v4().to_string();
        let mut grants = self.lock_grants();
        // Evict expired grants before checking capacity. This ensures the count
        // reflects only live grants within their 60-second TTL.
        grants.retain(|_, grant| grant.expires_at_ms >= now);
        if grants.len() >= MAX_GRANTS {
            // Pathological accumulation: 64 live grants at once is not reachable
            // in normal use. Refuse to insert rather than clearing all existing
            // grants (the old clear() would have denied any in-flight operations
            // that were legitimately pending). Surface the refusal immediately;
            // callers must never receive a grant-shaped value that cannot work.
            tracing::warn!(
                "authorization grant store is full ({MAX_GRANTS} live grants); \
                 refusing to issue a new grant to avoid evicting pending tokens"
            );
            return Err(
                "authorization grant capacity reached; retry after a pending request completes"
                    .into(),
            );
        }
        grants.insert(
            token.clone(),
            StoredGrant {
                operation,
                scope: scope.clone(),
                vault_id: vault_id.clone(),
                expires_at_ms,
            },
        );
        Ok(AuthorizationGrant {
            token,
            operation,
            scope,
            expires_at_ms,
            vault_id,
        })
    }

    pub fn consume(
        &self,
        token: &str,
        operation: SensitiveOperation,
        scope: Option<&str>,
        expected_vault_id: Option<&str>,
    ) -> Result<(), String> {
        if token.len() != 36 || !token.is_ascii() {
            return Err("invalid authorization token".into());
        }
        let now = Self::now_ms();
        let mut grants = self.lock_grants();
        grants.retain(|_, grant| grant.expires_at_ms >= now);
        let Some(grant) = grants.get(token) else {
            return Err("authorization is missing, expired, or already used".into());
        };
        if grant.operation != operation {
            return Err("authorization token does not permit this operation".into());
        }
        if grant.scope.as_deref() != scope {
            return Err("authorization token is scoped to a different resource".into());
        }
        if grant.vault_id.as_deref() != expected_vault_id {
            return Err("authorization token was issued for a different vault session".into());
        }
        grants.remove(token);
        Ok(())
    }
}

fn account_bound_scope(
    operation: SensitiveOperation,
    scope: Option<&str>,
) -> Result<Option<String>, String> {
    let binding = crate::commands::google_calendar::authorization_account_binding(operation)?;
    Ok(match binding {
        Some(identity) => Some(format!(
            "{}\n[account-binding:{identity}]",
            scope.unwrap_or_default()
        )),
        None => scope.map(str::to_owned),
    })
}

pub fn require_sensitive_operation(
    state: &crate::AppState,
    token: &str,
    operation: SensitiveOperation,
    scope: Option<&str>,
    expected_vault_id: Option<&str>,
) -> Result<(), String> {
    let bound = account_bound_scope(operation, scope)?;
    state
        .authorization
        .consume(token, operation, bound.as_deref(), expected_vault_id)
}

#[tauri::command]
pub async fn authorize_sensitive_operation(
    app: AppHandle,
    state: tauri::State<'_, crate::AppState>,
    operation: SensitiveOperation,
    scope: Option<String>,
) -> Result<AuthorizationGrant, String> {
    let (bound_vault_id, vault_name) = if operation.is_vault_bound() {
        let session_guard = crate::state::read_recover(&state.session, "session");
        let session = session_guard.as_ref().ok_or_else(|| {
            format!(
                "cannot authorize {} without an active vault session",
                operation.title()
            )
        })?;
        (
            Some(session.descriptor.id.clone()),
            Some(session.descriptor.name.clone()),
        )
    } else {
        (None, None)
    };

    // Capture before displaying consent, then recheck after consent so a
    // reconnect/account change while the dialog is open fails closed.
    let account_scope = account_bound_scope(operation, scope.as_deref())?;
    if operation.uses_google_browser_consent() {
        // The Google consent page is the second factor in this single-click
        // connection flow. The native OAuth command must still consume the
        // short-lived, operation/scope/account-bound authorization grant.
        return state
            .authorization
            .issue(operation, account_scope, bound_vault_id);
    }

    let title = operation.title().to_string();
    let impact = match (operation, scope.as_deref()) {
        (SensitiveOperation::GoogleDriveRead, Some(value))
            if value.starts_with("drive:docs:poll:") =>
        {
            "Check the selected Google document for changes up to 900 times over 15 minutes. This does not allow writes."
        }
        (SensitiveOperation::GoogleDriveRead, Some(value))
            if value.starts_with("drive:poll:")
                || value.starts_with("drive:docs-records:poll:") =>
        {
            "Check the selected folder for shared revisions up to 900 times over 15 minutes. This does not allow writes."
        }
        (SensitiveOperation::GitPull, Some(value)) if value.starts_with("overleaf:watch:") => {
            "Check this Overleaf project file up to 900 times over 15 minutes. Sharing still requires separate approval."
        }
        (SensitiveOperation::GoogleDriveWrite, Some(value))
            if value.starts_with("drive:docs:add:") =>
        {
            "Add the reviewed text to the end of the selected Google Docs tab. People with access will see this change."
        }
        (SensitiveOperation::GoogleDriveWrite, Some(value))
            if value.starts_with("drive:docs:create:") =>
        {
            "Create a new Google document containing the saved note as plain text in the selected folder."
        }
        (SensitiveOperation::GoogleDriveWrite, Some(value))
            if value.starts_with("drive:folders:create:") =>
        {
            "Create the requested Google Drive folder."
        }
        _ => operation.impact(),
    };
    let display_scope = scope
        .as_deref()
        .map(|value| display_sensitive_scope(operation, value))
        .transpose()?
        .filter(|value| !value.is_empty());
    let message = match (display_scope, vault_name.as_deref()) {
        (Some(scope), Some(vault)) => {
            format!("{impact}\n\nVault: {vault}\nScope: {scope}\n\nApprove this one operation?")
        }
        (None, Some(vault)) => {
            format!("{impact}\n\nVault: {vault}\n\nApprove this one operation?")
        }
        (Some(scope), None) => {
            format!("{impact}\n\nScope: {scope}\n\nApprove this one operation?")
        }
        (None, None) => format!("{impact}\n\nApprove this one operation?"),
    };

    let approved = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .message(message)
            .title(title)
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Approve once".into(),
                "Cancel".into(),
            ))
            .blocking_show()
    })
    .await
    .map_err(|error| format!("failed to display native authorization dialog: {error}"))?;

    if !approved {
        return Err("operation cancelled by user".into());
    }

    if account_bound_scope(operation, scope.as_deref())? != account_scope {
        return Err("Google account changed during approval. Review the operation again.".into());
    }
    state
        .authorization
        .issue(operation, account_scope, bound_vault_id)
}

/// Display the actual note and relay destination before issuing a one-time
/// collaboration grant. Opaque IDs must not push those security-critical fields
/// beyond the dialog's visible bounds.
fn display_sensitive_scope(operation: SensitiveOperation, scope: &str) -> Result<String, String> {
    if operation != SensitiveOperation::LiveCollaborationConnect {
        return Ok(sanitize_scope(scope));
    }
    let rest = scope
        .strip_prefix("live-remote:")
        .ok_or("Collaboration authorization scope is invalid")?;
    let mut pieces = rest.splitn(4, ':');
    let (Some(room), Some(document), Some(epoch), Some(destination)) =
        (pieces.next(), pieces.next(), pieces.next(), pieces.next())
    else {
        return Err("Collaboration authorization scope is incomplete".into());
    };
    let (note, endpoint_suffix) = destination
        .rsplit_once(":wss://")
        .ok_or("Collaboration authorization scope requires a secure relay")?;
    let endpoint = format!("wss://{endpoint_suffix}");
    let invalid_identity = |value: &str| {
        value.is_empty()
            || value.len() > 100
            || value
                .chars()
                .any(|ch| !ch.is_ascii_alphanumeric() && ch != '-' && ch != '_')
    };
    if invalid_identity(room)
        || invalid_identity(document)
        || epoch.parse::<u64>().ok().is_none_or(|number| number == 0)
        || note.len() > 260
        || note.is_empty()
        || !note.ends_with(".md")
        || note.starts_with('/')
        || note.contains('\\')
        || note
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
        || note.chars().any(|ch| ch.is_control() || ch == ':')
    {
        return Err("Collaboration authorization scope has an invalid document".into());
    }
    let parsed = reqwest::Url::parse(&endpoint)
        .map_err(|_| "Collaboration authorization scope has an invalid relay")?;
    if parsed.scheme() != "wss"
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || parsed.query().is_some()
        || parsed.path() != "/v1/live"
        || endpoint.len() > 260
    {
        return Err("Collaboration authorization scope has an unsafe relay".into());
    }
    // Do not truncate either reviewed destination: refuse the authorization
    // when they cannot be represented in a compact native dialog.
    let display = format!(
        "Note: {note}\nRelay endpoint: {endpoint}\nRoom: {room}\nDocument: {document}\nEpoch: {epoch}"
    );
    if display.len() > 600 {
        return Err("Collaboration authorization scope is too long to review".into());
    }
    Ok(display)
}

fn sanitize_scope(value: &str) -> String {
    value
        .chars()
        .filter(|ch| !ch.is_control())
        .take(180)
        .collect::<String>()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn google_consent_issuance_is_rate_limited_per_operation() {
        let broker = AuthorizationBroker::default();
        for _ in 0..GOOGLE_CONSENT_MAX_PER_WINDOW {
            broker
                .issue(SensitiveOperation::GoogleCalendarAuth, None, None)
                .expect("within the limit");
        }
        assert!(
            broker
                .issue(SensitiveOperation::GoogleCalendarAuth, None, None)
                .is_err()
        );
        // Other operations keep their own budget.
        assert!(
            broker
                .issue(SensitiveOperation::GoogleGmailAuth, None, None)
                .is_ok()
        );
        // Native-dialog operations are never throttled here.
        for _ in 0..=GOOGLE_CONSENT_MAX_PER_WINDOW {
            assert!(
                broker
                    .issue(SensitiveOperation::CreateBackup, None, None)
                    .is_ok()
            );
        }
    }

    #[test]
    fn grant_payload_rejects_unknown_fields() {
        let base = serde_json::json!({
            "token": "t", "operation": "code_execution", "scope": null, "expiresAtMs": 1
        });
        assert!(serde_json::from_value::<AuthorizationGrant>(base.clone()).is_ok());
        let mut extra = base;
        extra["injected"] = serde_json::json!(true);
        assert!(serde_json::from_value::<AuthorizationGrant>(extra).is_err());
    }

    #[test]
    fn live_relay_approval_shows_validated_note_and_endpoint_after_long_identifiers() {
        let room = "r".repeat(100);
        let document = "d".repeat(100);
        let scope = format!(
            "live-remote:{room}:{document}:7:notes/review.md:wss://relay.example.test/v1/live"
        );
        let display = display_sensitive_scope(SensitiveOperation::LiveCollaborationConnect, &scope)
            .expect("valid collaboration scope should be displayable");
        assert!(display.contains("Note: notes/review.md"), "{display}");
        assert!(
            display.contains("Relay endpoint: wss://relay.example.test/v1/live"),
            "{display}"
        );
        assert!(display.find("Note:").unwrap() < display.find("Room:").unwrap());
    }

    #[test]
    fn live_relay_approval_rejects_hidden_or_unsafe_destinations() {
        for scope in [
            "live-remote:room:doc:7:notes/review.md:https://relay.example.test/v1/live",
            "live-remote:room:doc:7:notes/review.md:wss://relay.example.test/other",
            "live-remote:room:doc:7:../other.md:wss://relay.example.test/v1/live",
            "live-remote:room:doc:7:notes/review.md:wss://user@relay.example.test/v1/live",
        ] {
            assert!(
                display_sensitive_scope(SensitiveOperation::LiveCollaborationConnect, scope)
                    .is_err(),
                "{scope}"
            );
        }
        let long_path = format!(
            "live-remote:room:doc:7:notes/{}.md:wss://relay.example.test/v1/live",
            "x".repeat(330)
        );
        assert!(
            display_sensitive_scope(SensitiveOperation::LiveCollaborationConnect, &long_path)
                .is_err()
        );
    }

    #[test]
    fn grants_are_one_time_operation_and_scope_bound() {
        let broker = AuthorizationBroker::default();
        let grant = broker
            .issue(
                SensitiveOperation::GitPush,
                Some("vault-a".into()),
                Some("vault-1".into()),
            )
            .unwrap();

        assert!(
            broker
                .consume(
                    &grant.token,
                    SensitiveOperation::GitPush,
                    Some("vault-a"),
                    Some("vault-1")
                )
                .is_ok()
        );
        assert!(
            broker
                .consume(
                    &grant.token,
                    SensitiveOperation::GitPush,
                    Some("vault-a"),
                    Some("vault-1")
                )
                .is_err()
        );
    }

    #[test]
    fn grants_reject_wrong_operation_or_scope() {
        let broker = AuthorizationBroker::default();
        let operation = broker
            .issue(
                SensitiveOperation::GitPush,
                Some("vault-a".into()),
                Some("vault-1".into()),
            )
            .unwrap();
        assert!(
            broker
                .consume(
                    &operation.token,
                    SensitiveOperation::GitPull,
                    Some("vault-a"),
                    Some("vault-1")
                )
                .is_err()
        );
        assert!(
            broker
                .consume(
                    &operation.token,
                    SensitiveOperation::GitPush,
                    Some("vault-a"),
                    Some("vault-1")
                )
                .is_ok(),
            "a mismatched request must not consume a valid grant"
        );

        let scope = broker
            .issue(
                SensitiveOperation::GitPush,
                Some("vault-a".into()),
                Some("vault-1".into()),
            )
            .unwrap();
        assert!(
            broker
                .consume(
                    &scope.token,
                    SensitiveOperation::GitPush,
                    Some("vault-b"),
                    Some("vault-1")
                )
                .is_err()
        );
        assert!(
            broker
                .consume(
                    &scope.token,
                    SensitiveOperation::GitPush,
                    Some("vault-a"),
                    Some("vault-1")
                )
                .is_ok(),
            "a mismatched scope must not consume a valid grant"
        );
    }

    #[test]
    fn grants_reject_mismatched_vault_identity() {
        let broker = AuthorizationBroker::default();
        let grant = broker
            .issue(
                SensitiveOperation::DeleteNote,
                Some("note.md".into()),
                Some("vault-a".into()),
            )
            .unwrap();

        // Attempting to consume with a different active vault must fail.
        assert!(
            broker
                .consume(
                    &grant.token,
                    SensitiveOperation::DeleteNote,
                    Some("note.md"),
                    Some("vault-b")
                )
                .is_err()
        );

        // Attempting to consume without an active vault must fail.
        assert!(
            broker
                .consume(
                    &grant.token,
                    SensitiveOperation::DeleteNote,
                    Some("note.md"),
                    None
                )
                .is_err()
        );

        // Consuming with the matching active vault succeeds and consumes the grant.
        assert!(
            broker
                .consume(
                    &grant.token,
                    SensitiveOperation::DeleteNote,
                    Some("note.md"),
                    Some("vault-a")
                )
                .is_ok()
        );

        // Non-vault-bound grant cannot be consumed against a vault-bound check.
        let global_grant = broker
            .issue(
                SensitiveOperation::DaemonControl,
                Some("daemon".into()),
                None,
            )
            .unwrap();
        assert!(
            broker
                .consume(
                    &global_grant.token,
                    SensitiveOperation::DaemonControl,
                    Some("daemon"),
                    Some("vault-a")
                )
                .is_err()
        );
        assert!(
            broker
                .consume(
                    &global_grant.token,
                    SensitiveOperation::DaemonControl,
                    Some("daemon"),
                    None
                )
                .is_ok()
        );
    }

    #[test]
    fn resource_sync_grants_are_plan_scoped() {
        let broker = AuthorizationBroker::default();
        let grant = broker
            .issue(
                SensitiveOperation::ResourceSync,
                Some("plan-a".into()),
                None,
            )
            .unwrap();
        assert!(
            broker
                .consume(
                    &grant.token,
                    SensitiveOperation::ResourceSync,
                    Some("plan-b"),
                    None
                )
                .is_err()
        );
    }

    #[test]
    fn issue_refuses_not_clears_when_store_is_full() {
        // Fill the store to MAX_GRANTS with non-expiring grants (TTL is 60s,
        // so they will all still be live during this test).
        let broker = AuthorizationBroker::default();
        let mut tokens = Vec::new();
        for _ in 0..MAX_GRANTS {
            let g = broker
                .issue(SensitiveOperation::GitPush, None, None)
                .unwrap();
            tokens.push(g.token);
        }

        // The next issue attempt should return an explicit refusal rather than
        // clearing all existing grants or returning an unusable token.
        let overflow = broker.issue(SensitiveOperation::GitPush, None, None);
        assert!(overflow.is_err(), "overflow issue must be rejected");

        // All previously issued tokens must still be live.
        for token in &tokens {
            assert!(
                broker
                    .consume(token, SensitiveOperation::GitPush, None, None)
                    .is_ok(),
                "pre-existing grant must survive an overflow issue attempt"
            );
        }
    }

    #[test]
    fn only_google_connection_intents_use_browser_consent_instead_of_a_native_prompt() {
        for operation in [
            SensitiveOperation::GoogleDriveAuth,
            SensitiveOperation::GoogleCalendarAuth,
            SensitiveOperation::GoogleGmailAuth,
        ] {
            assert!(operation.uses_google_browser_consent());
        }
        for operation in [
            SensitiveOperation::GoogleDriveRead,
            SensitiveOperation::GoogleDriveWrite,
            SensitiveOperation::GoogleCalendarWrite,
            SensitiveOperation::GoogleCalendarDisconnect,
            SensitiveOperation::GoogleGmailSend,
            SensitiveOperation::GoogleGmailWrite,
            SensitiveOperation::GoogleGmailDisconnect,
            SensitiveOperation::GoogleTaskWrite,
            SensitiveOperation::KeychainDelete,
            SensitiveOperation::RestoreBackup,
        ] {
            assert!(!operation.uses_google_browser_consent());
        }
    }

    #[test]
    fn vault_bound_operations_flag() {
        assert!(SensitiveOperation::DeleteNote.is_vault_bound());
        assert!(SensitiveOperation::ApplyBulkFix.is_vault_bound());
        assert!(SensitiveOperation::ApplyGitConflict.is_vault_bound());
        assert!(SensitiveOperation::CreateBackup.is_vault_bound());
        assert!(SensitiveOperation::DeleteBackup.is_vault_bound());
        assert!(SensitiveOperation::GitPull.is_vault_bound());
        assert!(SensitiveOperation::GitPush.is_vault_bound());
        assert!(SensitiveOperation::ImportVault.is_vault_bound());
        assert!(SensitiveOperation::PdfTranslation.is_vault_bound());
        assert!(SensitiveOperation::PublishSite.is_vault_bound());
        assert!(SensitiveOperation::RestoreBackup.is_vault_bound());
        assert!(SensitiveOperation::RestoreHistory.is_vault_bound());
        assert!(SensitiveOperation::CodeExecution.is_vault_bound());
        assert!(SensitiveOperation::LatexCompilation.is_vault_bound());

        assert!(!SensitiveOperation::DaemonControl.is_vault_bound());
        assert!(!SensitiveOperation::KeychainWrite.is_vault_bound());
        assert!(!SensitiveOperation::KeychainDelete.is_vault_bound());
        assert!(!SensitiveOperation::GoogleCalendarAuth.is_vault_bound());
        assert!(!SensitiveOperation::GoogleGmailAuth.is_vault_bound());
        assert!(!SensitiveOperation::ResourceSync.is_vault_bound());
        assert!(!SensitiveOperation::AiNetworkRequest.is_vault_bound());
    }
}
