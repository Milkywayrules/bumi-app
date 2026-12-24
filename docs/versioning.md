# Versioning

Three levels answer three questions and change at different speeds.

```mermaid
flowchart TB
  P[Planning: a milestone<br/>What are we working toward?] --> R[Product: a release<br/>What did households get?]
  R --> T1[Web app and API<br/>app@0.3.0]
  R --> T2[CLI<br/>cli@0.2.0]
  T1 --- A[API contract<br/>v1]
  T2 --- A
```

| Level | Form | Rule |
| --- | --- | --- |
| **Technical** | `app@X.Y.Z` and `cli@X.Y.Z`, git tags with [semantic versions](https://semver.org/) | The web app, API and MCP server deploy together and share one version. The CLI ships alone. `fix` raises the last number, `feat` the middle one, `!` marks a breaking change. Versions stay at `0.x` until the first public release |
| **Product** | `release-N`, a GitHub release | Versions that were tested together, with notes written for households. Production needs the owner's approval for the first launch |
| **Planning** | A milestone named after its outcome, such as "Our household never misses a bill" | No number, because plans change. It closes with the release that delivers it |

**The API contract has its own number.** People update a CLI or an AI connection late, so new optional fields keep the number, and a change that breaks an older client raises it.

A published tag never moves. Fix a bad release with a new one. A rollback restores the app and not the database, so every migration must also work with the previous version of the app.

The release tool is [still open](topic-tree.md#3-engineering).
