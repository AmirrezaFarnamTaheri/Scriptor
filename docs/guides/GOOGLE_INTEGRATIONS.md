# Google integrations

**English** · [فارسی](GOOGLE_INTEGRATIONS.fa.md) · [简体中文](GOOGLE_INTEGRATIONS.zh-CN.md) · [Русский](GOOGLE_INTEGRATIONS.ru.md) · [Deutsch](GOOGLE_INTEGRATIONS.de.md) · [Español](GOOGLE_INTEGRATIONS.es.md)

Scriptor's experimental desktop integrations connect Drive, Docs, Calendar,
Tasks and Gmail to a local vault. Markdown files remain the source of truth.
Drive checks the selected note only when you enable automatic checks or request a manual check.
With automatic checks enabled, a revision can apply automatically when the local
copy still matches a known shared ancestor. Concurrent changes require review.
Choose **Keep local version** to dismiss the proposal without writing either
copy. You can reopen it from the revision list. **Share saved version** sends
the saved text, so save your current draft first.

Google grants broad Drive access. Scriptor limits revision transfers to the
folder you select.
If your browser blocks local storage, automatic transfers stay off.

## Set up and connect

Enable **Gmail Manager** in Plugins, then open **Settings → Integrations**
and choose **Continue with Google**. One browser flow connects Drive, Docs,
Calendar, Tasks and Gmail to the same account and enables calendar sync.
It replaces the active identities for all three groups. Declining a required
permission leaves the current accounts unchanged. For narrower access,
use the individual service buttons instead. In releases configured by the Scriptor publisher, the sign-in opens
in your system browser and asks you to choose your Google account and approve
its requested permissions. **You do not need to create an OAuth client ID,
paste a password into Scriptor, or configure Google Cloud yourself.**

Scriptor installs and runs without a publisher Google Desktop OAuth client ID;
its local writing and organization features remain available. **Google account
connection is unavailable in unconfigured release builds.** To enable one-click
Google connection, the publisher registers an OAuth Desktop client and supplies
its public ID at build time. The installer workflow checks Actions secrets
`SCRIPTOR_GOOGLE_OAUTH_CLIENT_ID`, `VITE_GOOGLE_OAUTH_CLIENT_ID`,
`GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_CLIENT_ID` in order, then the
`SCRIPTOR_GOOGLE_OAUTH_CLIENT_ID` variable. Use a public desktop client ID only. Unconfigured development builds expose an
**Advanced: use your own Google OAuth client** option. Never enter a client
secret or access token in vault settings. [Google's installed-app guide](https://developers.google.com/identity/protocols/oauth2/native-app)
describes the developer-only registration.

Unified sign-in stores one session in the OS keychain. Switching an
individual service separates it from that session. Disconnecting a service
removes its local link. Revoke the grant at Google to withdraw permissions. Connect only the services you want, check the displayed account, and
enable the Gmail Manager plugin before using mail. Calendar sync can remain
disabled if you only use Drive or Gmail. A connection does **not** automatically
synchronize the entire vault.

## Share Markdown through Drive or Docs

Open **Drive collaboration** from the command palette. Browse accessible
folders, enter a folder ID manually, or create a folder after reviewing the
write permission request. Choose a record transport, then use **Save folder and
transport** to retain the selection for this vault.

Use Drive files to publish new immutable Markdown revisions. Older Google
Docs revision records can be read and reviewed. New revisions cannot be
published in that legacy format. Automatic sync starts off. Enable **Auto-sync this shared note** to exchange saved changes while the panel is open. Changing accounts, folders, transports or notes uses the preference for that specific combination.

If an incoming Drive revision fails to load, choose **Retry incoming revision**. Scriptor keeps automatic transfers paused while you review it. You can keep your local copy or save the reviewed merge.

For ordinary Google documents, browse documents inside the selected folder.
Text conversion is a separate workflow with an explicit loss warning and
content review. Editing the proposal clears approval. Choose **Discard import
preview** to select another document. Importing text keeps the Drive revision
history separate. Export creates a new document and leaves the original intact. Media files are not replicated with these Markdown records.

For transport formats, conflict handling and polling limits, see the
[collaboration contract](../validation/COLLABORATION_COMPLETION.md).

Enable **Watch this Google Doc** to review saved changes while you write. Drive, Docs and Overleaf remember separate intervals. The default is 10 seconds. Choose 1, 2 or 5 seconds for faster checks or up to 5 minutes for fewer requests. Each check waits for the previous one to finish. Recent activity shows up to ten events and the last editor when available. It cannot show live cursors or every keystroke.

To write with a co-author, select the shared document and open **Add text to a shared Google Doc**. Review the latest document, choose a tab, then enter and approve a paragraph. If someone edits first, refresh and check the ending before trying again. Your paragraph stays in the panel. If the result is uncertain, choose **Review latest document** and check whether your paragraph already appears before retrying. Restarting the watch does not authorize another send. This action only adds text to the end of the selected tab.

## Plan with Calendar and Tasks

In Integrations settings, discover calendars and task lists, choose the intended
resources and save. Manual identifiers remain available when discovery cannot
find a resource. Refresh the connection after changing its permissions.

The Tasks workspace shows local tasks and the weekly planner. Local time blocks
remain usable offline. Google Tasks due dates do not represent a scheduled time;
timed blocks use Calendar events. Select a vault task, set its start and end,
and save the local block. An existing timed event can be mapped explicitly.

Use **Review bidirectional sync** to compare loaded provider data with local
tasks and mapped blocks. Choose a direction for each change. Provider writes
require permission, and conflicting revisions require a fresh review. A
read-only calendar can be inspected and imported, but event pushes are disabled.
Review covers the loaded window and explicit mappings, not every Google event.

## Work with Gmail

Enable the Gmail plugin and open **Gmail Manager**. Search or refresh messages,
load additional pages, and select a message to read its plain text. The visible
list is bounded; refine the search when more messages remain than it can hold.

Import saves a new Markdown note in the originating vault. Message text is
escaped so email content is not interpreted as active Markdown or HTML. Import
does not overwrite an existing destination. Archive, trash and send are
separate reviewed provider actions. Compose sends plain text; a rejected
permission request or failed send retains the draft for correction or retry.

## Disconnect and recover

Disconnect removes the selected local credential bundle. It clears prepared
remote reviews and account-specific cached data without deleting local notes or
time blocks. Provider event mappings are not reused for a different account or
calendar. A request already submitted to Google may finish after cancellation;
switching accounts prevents its stale result from replacing the new workspace.

Local disconnect does not revoke Google's app-wide authorization. To revoke
that authorization, manage the app's permissions in your Google Account; this
can affect more than one connected service.

| Problem | Next step |
|---|---|
| Authentication expired or required | Reconnect the affected service and refresh its data. |
| Resource missing or access denied | Confirm the account and resource ID, check its sharing permissions, then rediscover it. |
| Pagination or discovery failed | Refresh to start a new traversal; partial discovery is rejected. |
| Settings have unsaved changes | Save the configuration before using a workspace launch link. |
| Remote revision changed | Fetch again and prepare a new review before applying a write. |

These integrations remain experimental. Browser fixtures verify application
behavior without accessing Google accounts. Live OAuth, shared-drive access and
packaged desktop behavior need separate provider and device verification. See
the [capability ledger](../CAPABILITY-MATURITY.md) for support status and the
[verification record](../VERIFICATION.md) for evidence.
