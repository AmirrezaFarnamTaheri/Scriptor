# How Scriptor uses Google data

This draft covers the desktop Google integration. Before publication the publisher must confirm the data practices below, identify the operator and provide a monitored privacy contact and effective date.

## What you connect

You can write local notes without connecting Google. When you choose a Google service, the desktop app opens Google in your browser. Google handles your password. Scriptor uses your account email to identify the connection and stores Google credentials in the operating system credential store.

- **Drive and Docs** use files available to Scriptor to compare and share note revisions, import text and export documents. Automatic checks can transfer revisions while enabled. The device caches shared note text and collaborator identity.
- **Calendar and Tasks** use calendar names, permissions, events and tasks to display your schedule and synchronize changes. Your local time blocks and links to Google items can remain on the device.
- **Gmail Manager** searches and displays messages, manages labels and sends messages you approve. Compose text stays in window memory. If delivery is uncertain, Scriptor can store a local flag associated with the sender address to prevent an accidental repeat send. The flag contains no message body.

Shared sign-in connects these service groups to one account and enables calendar synchronization. You can connect services separately instead.

## Where information goes

The desktop app communicates with Google APIs to perform these operations. Recipients receive mail you send. People with access to a shared destination may see material you put there. Imported text becomes local note content and can subsequently be included in backups, exports, synchronization, plugins or AI requests depending on what you enable and authorize. Review those settings before importing sensitive information.

Scriptor’s use and transfer of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## Disconnecting and deleting data

Disconnect the service in Settings → Integrations to remove its local connection. To revoke access at Google, remove Scriptor under [Google account connections](https://myaccount.google.com/connections). This can affect several services. Requests already submitted may finish.

Disconnecting does not delete your local notes, time blocks, exported files, backup copies or Google records. Remove local copies and backups separately and use Google’s own controls for remote files, events, tasks and mail. Closing the window discards unsent compose text. Copies already shared with other people may remain with them.
