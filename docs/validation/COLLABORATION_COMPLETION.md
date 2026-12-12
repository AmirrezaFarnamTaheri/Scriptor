# Drive collaboration polling, opaque Google Docs transport and text translation

These capabilities remain experimental and explicitly opted in. No live account, credential mutation or provider write was performed during verification.

## Polling

With a connected account, selected folder and open note, automatic checks are on by default unless disabled for that scope. The native authorization covers a finite lease of up to 90 requests over 15 minutes, at least 10 seconds apart. A visible panel can request another lease when the previous one ends. Each new lease still requires native authorization.

The first complete listing establishes a baseline. A partial listing requires manual pagination. For later revisions, a matching known ancestor and unchanged local copy permit a guarded fast-forward. A saved local change can be shared as an immutable Drive JSON revision. Concurrent edits or an unknown base require review. Keeping the local version dismisses the proposal without writing either copy. A reviewer can reopen the revision from the list.

Hiding the window, changing context, switching off checks or closing the panel retires the lease and invalidates late responses. Failed checks back off for 20 and then 40 seconds. After three failures, check the connection and restart checks.

## Google Docs

Legacy Google Docs revision records are read-only. Scriptor reads the existing base64-encoded Markdown envelope and verifies its checksum. Choose Drive files for new immutable revisions.

The decoder accepts one tab, bounded plain-text paragraph runs and the single newline added by Docs. Edited schema markers, noncanonical envelopes, checksum mismatches, extra tabs, nested tabs and non-text blocks fail. Record and note size limits apply before upload; opaque text is bounded below the native four-MiB response budget. Embedded asset files are not synchronized by this transport.

The separate **text translation** workflow imports or exports ordinary Google documents.

Read authorization is scoped to a selected file in the selected folder. Native metadata validation requires a live Google Docs MIME type and the exact approved parent. The Docs API requests all tabs, then the renderer translates bounded paragraph text/headings/table text into a reviewed merge. Unknown blocks fail instead of being silently discarded. Embedded objects and smart chips become marked placeholders. Disclosure explicitly covers loss of comments, suggestions, history, layout, headers/footers/footnote text, tab navigation, rich styles, lists and access permissions.

Users must resolve conflicts and separately accept conversion losses before applying. Apply uses the existing editor save coordinator and the source content hash captured for that preview. Per-vault/folder ancestry remains in the existing validated cache.

Export creates a **new plain-text Google document** from the saved Markdown under separate write authorization. Markdown syntax stays literal; this is a text copy, not rich Markdown layout conversion. Existing Google documents are never updated or replaced. Native input/output size limits and strict request types remain enforced. The export API returns the new document identity and the UI reports creation only after its response.

The encoded Google documents are immutable transport records; the local Markdown file remains the editable surface. Rich-content round-trip preservation is not claimed for optional text conversion. The implementation follows the provider's documented [file conversion upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads) and [all-tabs document read](https://developers.google.com/workspace/docs/api/how-tos/tabs) contracts.

## Verification

Focused renderer tests initially failed for missing translator/poll policy modules, then passed: 10 tests across the existing merge/mapping cases, Docs headings/tables/tab content, explicit loss disclosure, unsupported shapes and size rejection, and bounded retry policy. Owned ESLint and renderer typecheck passed.

Native focused tests cover wrong-vault rejection, request-rate and expiry/budget enforcement, exact folder/MIME/deleted-document rejection, and copy limits. Their execution is coordinated with the root native verification pass.

Every explicit remote read or append also threads its originating vault into the native boundary and validates it before consuming approval. The native session lease remains held through the exchange. A deferred-authorization regression verifies a stale-origin request retains its original vault ID and is refused. Opaque-record tests check Unicode and mixed line endings, canonical markers, a specific checksum mismatch, multiple tabs and non-text rejection.

`e2e/collaboration-workflows.spec.ts` exercises explicit polling consent, stopping with a delayed reply, folder changes without renewed consent, three-error backoff, Docs preview/loss acceptance, new-document-only export, a manually reviewed merge through the vault-bound save path, opaque Docs append/read/poll routing and stale-origin refusal. Fixture wiring is opt-in under `e2e:collaboration` and absent from production bridge behavior. All six workflows passed alongside the independent six-workspace geometry/focus audit, Capture regressions, Overleaf workflows and publication regression in the **12/12** final browser run (`artifacts/verification/drive-overleaf-final.log`).
