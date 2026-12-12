# Five Google integration workflows

Scope: complete the existing Drive, Docs, Calendar, Tasks and Gmail workflows.
Sheets and Slides are outside this request. These desktop integrations remain
experimental until the separate live-account and packaged-client gates pass.

## Configuration and account ownership

In release builds, Settings → Integrations uses Scriptor's application-owned
public Desktop OAuth client ID, injected at build time through
`VITE_GOOGLE_OAUTH_CLIENT_ID`. End users do not register credentials or paste a
client ID. Each Connect action opens Google's own sign-in/consent flow in the
system browser. The native PKCE loopback callback receives the authorization
code; credentials remain in the OS keychain. Scriptor never asks users for
Google passwords.

The release workflow optionally reads the **public** GitHub Actions repository
variable `SCRIPTOR_GOOGLE_OAUTH_CLIENT_ID`. Installer packaging and release
quality remain available when it is absent; the packaged application reports
Google sign-in as unavailable until a genuine client is configured. The
publisher must register a genuine Desktop OAuth client in Google Cloud,
configure its consent screen and scopes, and complete any Google approval
requirements before promising one-click Google account connection. A
placeholder value in `.env.e2e` is only for mocked browser tests; it cannot
authorize real users and must never be shipped as a real client ID.

Legacy `calendar_sync.google_client_id` values remain supported in development
builds and can be entered in the collapsed developer setup. The public client
ID is not a client secret, but it must identify the publisher's registered
application. A client ID alone cannot certify live OAuth or grant permissions.

Drive/Docs, Calendar/Tasks and Gmail each have independent connection status,
connect/reconnect and local disconnect controls. Credentials remain in three
separate OS-keychain bundles. Disconnect removes only the selected local bundle,
invalidates pending native OAuth work and informs other mounted consumers.
Google's app-wide authorization can be revoked separately in Google Account
permissions; doing so may affect multiple service grants.

Gmail controls require the explicitly enabled Gmail plugin. Disabled Gmail never
probes its account from Settings. Public config mutations use the originating
vault identity and serialized config merger. Failed persistence remains visible
without deleting successfully connected credentials. Workspace launch links are
disabled while Settings has unsaved edits; save before leaving.

## Resource selection and workflows

- Calendar and Tasks discover bounded complete calendar/task-list collections,
  retaining primary/default choices and manual identifiers for recovery.
  Selection persists in the existing vault settings. Read-only calendars remain
  readable; event pushes require confirmed write access. Provider revisions and
  explicit native approvals protect writes. Tasks title/notes limits are checked
  across an entire batch before any provider mutation.
- Drive lists accessible folders with bounded pagination and duplicate removal.
  Creating a folder requires its own write approval. Saving the folder and record
  transport persists `google_drive_folder_id` and `google_drive_transport` in
  `calendar_sync`. Account changes discard remote resources, preview state and
  ancestry. Shared-drive flags apply consistently to listings, metadata, media
  and uploads.
- Docs discovery is confined to the selected folder. Byte-preserving opaque
  Markdown records and optional reviewed text conversion remain separate modes.
  Conversion requires loss consent and content-hash review; export creates a new
  document. Existing rich documents are never overwritten. See
  [the transport contract](../../validation/COLLABORATION_COMPLETION.md).
- Gmail loads at most 50 metadata records per page and retains at most 250 visible
  messages. Search, pagination and detail reads reject stale replies. Text import
  escapes active Markdown/HTML and writes only to a missing destination in the
  originating vault. Vault replacement suppresses obsolete indexing/navigation
  and notifications. Sending validates recipients and headers, encodes Unicode
  subjects and long body lines, and requires native approval. Archive/read/trash
  actions retain the same boundary.

## Verification evidence and limits

No local application, install, test, build, lint, typecheck or formatter was run
for this completion. GitHub workers own all executable verification. Authored
behavioral coverage includes resource/parser limits, discovery lifecycle,
independent account lanes, late OAuth/unmount/config failure, cross-vault Gmail
import, provider MIME parsing and native Tasks boundary cases.

Browser suites: `e2e/google-ecosystem-workflows.spec.ts` and
`e2e/google-gmail-workflows.spec.ts`. Fixtures explicitly opt in and never access
real Google accounts. Coverage includes folders, Docs review/conflicts, resource
selector persistence, read-only Calendar, account changes, Gmail search/pages,
native approval cancellation, stale responses, keyboard, RTL and 200% zoom.
Hosted evidence must be recorded against the final committed source, including
all new screenshots; authored tests alone are not passing evidence.

Commit `7676ea60510b26d65efcc92de298bb5393b31a73` passed hosted Rust,
frontend/accessibility/TUI/daemon, desktop compilation, localization, all 605
source cases and zero-warning lint. The populated workflow lane passed all 134
cases and the visual lane passed all 108. All 148 workflow images were inspected
individually. The full browser lane was still running at this checkpoint.
The current suite defines 76 paired states (152 images), adding light/dark Gmail
error contrast checks. These additions and supplementary-Unicode citation
boundaries require their own hosted result; use the final PR checks for acceptance.
Four documented optional Typst upstream advisories remain unsuppressed and block
the supply-chain/release gate.

Primary provider references: [OAuth](https://developers.google.com/identity/protocols/oauth2),
[shared drives](https://developers.google.com/workspace/drive/api/guides/enable-shareddrives),
[Tasks field limits](https://developers.google.com/tasks/reference/rest/v1/tasks).
Live OAuth login/refresh/reconnect, account switching, shared-drive membership,
Google app approval and packaged WebView behavior still require separate
provider/device evidence; fixture passes cannot establish those facts.
