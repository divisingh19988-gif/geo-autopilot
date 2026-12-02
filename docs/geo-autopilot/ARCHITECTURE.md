# Architecture

geo-autopilot is OpenSEO plus a set of new feature folders. OpenSEO is written for Cloudflare Workers. In Docker it runs on [celld](https://github.com/denoland/celld), a runtime that provides the same database, storage, durable workflows and scheduled jobs on your own machine.

## Services in the Docker edition

```mermaid
flowchart LR
    subgraph host["Your server"]
        WEB["web<br/>nginx"] --> RUN["runtime<br/>celld + app"]
        RUN --> STO[("storage<br/>RustFS")]
        RUN --> GW["crawl gateway"]
        INIT["init<br/>secrets + migrations,<br/>then exits"] -.-> RUN
    end
    GW --> NET["public websites<br/>(private addresses blocked)"]
```

| Service         | Job                                                                                |
| --------------- | ---------------------------------------------------------------------------------- |
| `web`           | nginx in front of the app, on `127.0.0.1:3001` by default                          |
| `runtime`       | Runs the app, its MCP server, the scheduler and the durable workflows              |
| `storage`       | S3-compatible storage holding the SQLite database and files                        |
| `crawl-gateway` | All site crawling goes through it, so crawls can't reach private network addresses |
| `init`          | Generates secrets on first start, applies migrations, then exits                   |

## Scheduling

The app's `scheduled()` handler in [`src/server.ts`](../../src/server.ts) runs on two triggers declared in [`wrangler.standalone.json`](../../wrangler.standalone.json):

- **Every 5 minutes:** repair stuck audits, then start due rank checks and AI visibility checks in parallel.
- **Daily at 03:17:** clean up expired sign-in data.

**Verified in Phase 0:** on the Docker edition, the runtime logged the rank scheduler's summary at exactly 15:40:00 and 15:45:00 UTC, two consecutive ticks. Every autopilot feature relies on this.

The autopilot adds its own sweeps to the same 5-minute list. Each uses the claim-then-start pattern OpenSEO already uses for AI visibility: move the job's next run forward first, then start it. A job that fails moves on instead of blocking the others.

```mermaid
sequenceDiagram
    participant Cron as scheduler (5 min)
    participant DB as database
    participant WF as ContentWorkflow
    participant CMS as WordPress
    participant Slack

    Cron->>DB: projects with content due?
    DB-->>Cron: project A
    Cron->>DB: claim: move next run forward
    Cron->>WF: start for project A
    WF->>WF: pick, research, draft, gate
    WF->>CMS: create draft (id saved at once)
    WF->>Slack: draft ready
    Note over CMS: an owner or admin approves
    Cron->>CMS: each tick, check status of drafts in flight
```

## Where the new code lives

New work stays in its own folders so upstream releases merge cleanly:

| Path                                      | What                                                       |
| ----------------------------------------- | ---------------------------------------------------------- |
| `src/server/features/alerts/`             | Slack channel, events, change detectors                    |
| `src/server/features/cms/`                | WordPress, Ghost and Webflow adapters behind one interface |
| `src/server/features/content/`            | Target picking, research, drafting, the quality gate       |
| `src/server/features/autopilot/`          | Status card, budgets, kill switch                          |
| `src/server/workflows/ContentWorkflow.ts` | The durable content pipeline                               |
| `src/server/mcp/tools/`                   | New MCP tools, one file each                               |
| `.agents/skills/`                         | New agent skills                                           |
| `docs/geo-autopilot/`                     | These docs                                                 |

Touches to shared files are kept small: the cron list in `src/server.ts`, workflow exports, the `workflows` lists in both wrangler files, MCP tool registration, the plugin skill list and navigation.

## Rules the fork follows

From OpenSEO's [`AGENTS.md`](../../AGENTS.md): server function, then service, then repository. Every table exists in both SQLite and Postgres, and a parity test enforces it. Untrusted input is validated with Zod. Each feature gets a design spec in `docs/maintainers/specs/`.

## Tests

| Check                                      | Command         | Status                 |
| ------------------------------------------ | --------------- | ---------------------- |
| Format, dead code, types, lint, skill sync | `pnpm ci:check` | clean                  |
| Unit and integration tests                 | `pnpm test`     | 2,141 of 2,141 passing |
