# `@scriptor/portal`

Quick capture, sticky notes, portal shortcuts, and local clipboard helpers for the desktop shell.

## Shipped

- Portal panel with shortcut registry and sticky-note layout.
- Quick capture todos and local storage adapters.
- Validate runner for defaults and clipboard utilities.

Each vault has a separate local fallback. When a vault opens, its saved workspace takes precedence unless a local edit arrived during loading. Existing unscoped drafts stay in the local workspace without a vault.

## Validation

```powershell
pnpm check:portal
```
