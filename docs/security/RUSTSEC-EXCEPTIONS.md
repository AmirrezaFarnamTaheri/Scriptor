# RustSec advisory exception ledger

This ledger owns every advisory temporarily ignored by `cargo-deny`. An ignore records a reviewed dependency constraint, its owner, a re-review date, and an exit condition. Upgradeable vulnerabilities remain denied by CI.

**Owner:** Scriptor release and security maintainers

**Review cadence:** monthly and before every production tag

**Last full review:** 2026-11-02

**Next full review:** 2027-01-01

## 2026-12-12 exception review

Checked the package versions and direct dependents in the integrated lockfile against
[RustSec revision 9af89d8](https://github.com/RustSec/advisory-db/tree/9af89d8dc6de67777f9d58b78106c8add835ea2b).
Removed RUSTSEC-2024-0370 because the graph no longer contains proc-macro-error.
All eleven remaining exceptions cover unmaintained packages with no listed patched
version. Ten expired reviews now run through January 1. The existing chrono deadline
is unchanged. This check covers the exception list only. The full dependency audit
remains a separate release requirement.

## Active exceptions

The table gives the next review date for each exception. Earlier assessments from [October](../_archived/validation/RUSTSEC-2026-10-02.md) and [November](../_archived/validation/RUSTSEC-2026-11-02.md) describe previous lockfiles.

| Advisory | Dependency family | Reachability | Owner | Upstream | Review by | Exit condition |
| --- | --- | --- | --- | --- | --- | --- |
| RUSTSEC-2023-0089 | `atomic-polyfill` 1.0.3 via `heapless` 0.7.17 via `postcard` 1.1.3 | Locked heapless serialization compatibility graph; check production target/feature activation | Release/Security | https://rustsec.org/advisories/RUSTSEC-2023-0089.html | 2027-01-01 | Remove when postcard/heapless drops atomic-polyfill or validated feature removal eliminates it |
| RUSTSEC-2024-0436 | `paste` 1.0.15 via `biblatex` 0.12.0 / `hayagriva` 0.10.1 | Citation-engine and Typst bibliography build-time macro expansion | Release/Security | https://rustsec.org/advisories/RUSTSEC-2024-0436.html | 2027-01-01 | Remove when bibliography parents adopt maintained macro expansion or no longer resolve paste |
| RUSTSEC-2024-0449 | `unsafe-libyaml` 0.2.11 via `serde_yaml` 0.9.34+deprecated through `hayagriva` 0.10.1 and `typst-library` 0.15.1 | Bibliography import and Typst YAML parsing; external bibliography input can be untrusted | Release/Security | https://rustsec.org/advisories/RUSTSEC-2024-0449.html | 2027-01-01 | Migrate bibliography/Typst parents to maintained YAML parsing, remove the transitive crate and ignore after citation/PDF regression coverage |
| RUSTSEC-2025-0141 | `bincode` 1.3.3 via `syntect` 5.3.0 / `two-face` 0.4.5 / Typst | Embedded PDF syntax highlighting dependency; no arbitrary syntax-definition file loading | Release/Security | https://rustsec.org/advisories/RUSTSEC-2025-0141.html | 2027-01-01 | Migrate Typst highlighting to a maintained serialization parent or remove syntect after equivalent formatting tests |
| RUSTSEC-2026-0206 | `rustybuzz` 0.20.1 via Typst layout / `krilla` 0.8.2 / `usvg` 0.47.0 | Font shaping in PDF export; bundled fonts only | Release/Security | https://rustsec.org/advisories/RUSTSEC-2026-0206.html | 2027-01-01 | Upgrade Typst and layout parents to maintained harfrust after PDF visual parity testing |
| RUSTSEC-2026-0192 | `ttf-parser` 0.25.1 via Typst, `fontdb`, `usvg` and rustybuzz | Bundled TrueType parser in PDF generation; arbitrary source fonts denied | Release/Security | https://rustsec.org/advisories/RUSTSEC-2026-0192.html | 2027-01-01 | Upgrade to Typst font stack using maintained skrifa and verify shaping/embedding |
| RUSTSEC-2024-0320 | `yaml-rust` 0.4.5 via `syntect` / `two-face` / Typst | PDF syntax highlighting graph; distinct from user frontmatter | Release/Security | https://rustsec.org/advisories/RUSTSEC-2024-0320.html | 2027-01-01 | Upgrade syntect parent to yaml-rust2 or saphyr, confirm syntax parity |
| RUSTSEC-2026-0370 | `zvariant` 5.13.1 via `zbus` 5.18.0 and `zbus_names` 4.3.4 | Linux keyring: `scriptor-system-bridge` → `keyring` 4.2.0 → zbus-based Secret Service backend | Release/Security | https://rustsec.org/advisories/RUSTSEC-2026-0370.html | 2027-01-01 | Switch the keyring backend to a maintained D-Bus implementation / zbus 6 and confirm Linux credentials and packaging |
| RUSTSEC-2026-0371 | `zbus_names` 4.3.4 via `zbus` 5.18.0 | Linux keyring: `secret-service` 5.1.0 and `zbus-secret-service-keyring-store` 1.0.0 | Release/Security | https://rustsec.org/advisories/RUSTSEC-2026-0371.html | 2027-01-01 | Migrate parents to `zbus::names` in zbus 6; verify D-Bus keyring integration |
| RUSTSEC-2026-0372 | `zvariant_derive` 5.13.1 via `zvariant` 5.13.1 | Linux keyring via legacy zbus 5 wire-format dependencies | Release/Security | https://rustsec.org/advisories/RUSTSEC-2026-0372.html | 2027-01-01 | Migrate parents to zbus 6 wire/derive implementation and drop standalone macros |
| RUSTSEC-2026-0543 | `chrono` 0.4.45, direct in first-party crates and transitive via Typst/hayagriva parents | Date and time parsing, formatting and arithmetic for notes, tasks, daily notes, history and audit logs | Release/Security | https://rustsec.org/advisories/RUSTSEC-2026-0543.html | 2027-02-01 | Migrate first-party crates to `jiff` with round-trip tests for every stored date format; remove when no first-party crate depends on `chrono` and transitive parents are tracked separately |

## Review procedure

1. Fetch the current official RustSec database and run `cargo audit` and `cargo deny check` against the locked graph, including production targets and optional features.
2. Check withdrawals, patched versions, advisory type, target/feature reachability, and the parent preventing a compatible migration.
3. Remove an ignore immediately when its advisory is withdrawn, its package is absent, or a compatible maintained path is verified.
4. Record fresh evidence before extending a deadline; never suppress a new vulnerability to make a gate pass.
5. Treat an expired review or unresolved vulnerability-class advisory as a production release blocker. A current maintenance ledger alone is not release certification.
