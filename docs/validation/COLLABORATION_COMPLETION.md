# Drive collaboration polling, opaque Google Docs transport and text translation

These capabilities remain experimental and explicitly opted in. No live account, credential mutation or provider write was performed during verification.

## Polling

Automatic checks require explicit opt-in for the account, vault, folder, transport and open note. The native authorization covers a finite lease of up to 900 checks over 15 minutes, at least one second apart. Drive, Docs and Overleaf each remember an independent interval (1, 2, 5, 10, 15, 30, 60, 120 or 300 seconds). The default is 10 seconds. Each interval starts after the previous check finishes. Network delays, throttling and failures can extend it. A visible panel can request another lease when the previous one ends. Each new lease still requires native authorization.

The newest revision on the first page establishes a baseline. In a paginated folder, only changes above that known revision are candidates, oldest first. A missing boundary pauses transfers until the writer reviews history and restarts auto-sync. Checking for changes preserves manually loaded pages. For later revisions, a matching known ancestor and unchanged local copy permit a guarded fast-forward. A saved local change can be shared as an immutable Drive JSON revision. Concurrent edits or an unknown base require review. Keeping the local version dismisses the proposal without writing either copy. A reviewer can reopen the revision from the list.

Hiding the window, changing context, switching off checks or closing the panel retires the lease and invalidates late responses. Failed checks back off for 20 and then 40 seconds. After three failures, check the connection and restart checks.

## Google Docs

Legacy Google Docs revision records are read-only. Scriptor reads the existing base64-encoded Markdown envelope and verifies its checksum. Choose Drive files for new immutable revisions.

The decoder accepts one tab, bounded plain-text paragraph runs and the single newline added by Docs. Edited schema markers, noncanonical envelopes, checksum mismatches, extra tabs, nested tabs and non-text blocks fail. Record and note size limits apply before upload; opaque text is bounded below the native four-MiB response budget. Embedded asset files are not synchronized by this transport.

The separate **text translation** workflow imports or exports ordinary Google documents.

Read authorization is scoped to a selected file in the selected folder. Native metadata validation requires a live Google Docs MIME type and the exact approved parent. The Docs API requests all tabs, then the renderer translates bounded paragraph text/headings/table text into a reviewed merge. Unknown blocks fail instead of being silently discarded. Embedded objects and smart chips become marked placeholders. Disclosure explicitly covers loss of comments, suggestions, history, layout, headers/footers/footnote text, tab navigation, rich styles, lists and access permissions.

Users must resolve conflicts and separately accept conversion losses before applying. Apply uses the existing editor save coordinator and the source content hash captured for that preview. Editing the proposed text clears approval. A Docs text copy cannot establish or replace a Drive revision ancestor. Each revision transport has its own cache and opt-in.

Export creates a **new plain-text Google document** from the saved Markdown under separate write authorization. Markdown syntax stays literal; this is a text copy, not rich Markdown layout conversion. This export leaves existing documents unchanged. Native input/output size limits and strict request types remain enforced. The export API returns the new document identity and the UI reports creation only after its response.

The encoded Google documents are immutable transport records; the local Markdown file remains the editable surface. Rich-content round-trip preservation is not claimed for optional text conversion. The implementation follows the provider's documented [file conversion upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads) and [all-tabs document read](https://developers.google.com/workspace/docs/api/how-tos/tabs) contracts.

## Adding a paragraph to an existing document

The dedicated contribution action reads the current document, requires an editable revision and shows the end of the selected tab. The one-use approval covers the Google account, vault, file, folder, tab, revision and exact paragraph. The native command checks folder membership and excludes managed revision files. It submits one insert at the end of the selected tab with [requiredRevisionId](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate). A stale revision cannot commit. An unconfirmed response requires another review before sending again.

## Verification

Run the collaboration and Google ecosystem browser workflows for consent, stale previews, account changes, pagination and conflict handling. The native tests cover lease budgets, vault identity, folder membership, MIME checks and payload limits. These fixtures do not establish live account compatibility.
