# Scriptor Google OAuth submission

## Release decision

Hold public submission until the production project, public pages, screencast and live tests below are verified. The published 1.5.0 installer predates the permission changes. Use a newly built desktop installer for review.

## Cloud configuration

1. Use distinct Google Cloud projects for development and production. Create a Desktop OAuth client in each. Enable the Drive, Docs, Calendar, Tasks and Gmail APIs for the features offered.
2. In [Branding](https://console.cloud.google.com/auth/branding), use Scriptor, a monitored support address and current developer contacts. Verify domain ownership. Publish a public homepage with the download, feature descriptions, privacy policy and terms. Check every link signed out. Review the [privacy text](GOOGLE_DATA_DISCLOSURE.md) against the shipping build before publishing it.
3. Set the production project's public desktop client ID as the GitHub Actions variable SCRIPTOR_PRODUCTION_GOOGLE_CLIENT_ID. Never put a client secret in Vite or the repository. Preview builds use the separate development client described in the [integration guide](../../docs/guides/GOOGLE_INTEGRATIONS.md). Confirm the project number in each console separately. Different client IDs alone do not prove separate projects.

   - Test sign-in and refresh on a clean installation without the publisher’s environment. If Google requires a desktop client secret, block distribution until the installer supports that client. The local `SCRIPTOR_GOOGLE_DESKTOP_CLIENT_FILE` override only validates the publisher setup. Never distribute the downloaded JSON to users.
4. In [Data Access](https://console.cloud.google.com/auth/scopes), request only the scopes listed below. Remove full Drive and the redundant Gmail send scope from the production submission. Check existing clients on the project before removing anything they still use.
5. Under [Audience](https://console.cloud.google.com/auth/audience), configure External. For testing, list each authorized tester on the actual client project. A testing-only 403 requires an approved tester. For public release, the project owner must choose Publish app and complete [Verification Center](https://console.cloud.google.com/auth/verification). Publishing alone does not grant verification.
6. Gmail mailbox access remains restricted. Confirm the permitted use case and whether a security assessment applies with Google. Document every server transfer, including optional AI, plugins and sharing, before claiming any device-only exemption. If the use case is ineligible, remove Gmail from the submission build and shared authorization before submitting.

## Scope justifications for reviewers

Scriptor is a desktop Markdown workspace. Local notes work without a Google account. Users connect service groups separately or explicitly review and approve shared sign-in when Gmail Manager is enabled. Shared sign-in replaces the connected identities and enables calendar synchronization.

| Scope suffix | Why Scriptor requests it | What to demonstrate |
|---|---|---|
| openid and email | Identify the connected account and prevent operations against the wrong account. | Show the account before approving a write and after switching. |
| drive.file | Create revision folders, save and compare Markdown revisions and export or update accessible Docs. | Create a folder in Scriptor and export a synthetic note. Show an unrelated file stays inaccessible on a clean grant. |
| calendar.calendarlist.readonly | List available calendars and identify writable destinations. | Choose a calendar and show the selected destination. |
| calendar.events | Read events alongside local tasks and synchronize approved time blocks. | Preview a new block, approve it and show the resulting event. |
| tasks | Read task lists and synchronize reviewed task changes. | Show a task before and after a confirmed push. |
| gmail.modify | Read and search messages, update mailbox labels and send user-composed mail. Read-only and send-only access cannot perform label changes. | Enable Gmail Manager, search a test mailbox, change a label and review a send to a controlled recipient. |

Except for openid and email, prepend https://www.googleapis.com/auth/ to each suffix. The Gmail permission already supports sending. Drive file access does not make arbitrary existing files available by pasted ID. Scriptor currently has no Google Picker. Verify cross-account revision discovery separately before advertising that workflow.

## Recording and acceptance checklist

- Record an unlisted, accessible walkthrough using the exact submission client and synthetic data. Show the homepage, installation, Settings → Integrations, system browser consent, visible app name, client ID and each requested permission. Keep authorization codes, tokens and personal data out of the recording.
- Start from a clean grant. Show individual sign-ins without Gmail, then enable Gmail Manager and record the shared sign-in review. Show every operation in the table and the local disconnect action.
- Deny one permission. Confirm the previous account remains intact. Test refresh after expiry, account replacement, Google-side revocation and reconnection. Existing broad grants are not narrowed by installing an update.
- Verify a second tester can access the intended shared resources. Test conflicts, interrupted writes, no duplicate events, tasks or sends, and preservation of unrelated files. Record unsupported cases explicitly.
- Attach the production client and project IDs, signed installer version and checksum, public page URLs, review video URL, test results and security assessment decision to the submission record. Never include credentials.

[Google production policy](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance) · [Restricted scope review](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) · [Drive authorization](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Gmail authorization](https://developers.google.com/workspace/gmail/api/auth/scopes)
