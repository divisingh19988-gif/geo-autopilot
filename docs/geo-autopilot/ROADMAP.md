# Roadmap

geo-autopilot ships in three releases after a verification phase. Each release ends with the full check suite green (`pnpm ci:check` and `pnpm test`) and an end-to-end run of its own features against local CMS containers and the free DataForSEO sandbox.

```mermaid
flowchart LR
    P0["Phase 0<br/>fork + verify"]:::done --> MVP["MVP<br/>WordPress content autopilot<br/>with approval"]:::next
    MVP --> R2["Release 2<br/>Ghost, Webflow,<br/>change alerts"]:::later
    R2 --> R3["Release 3<br/>scheduled audits,<br/>backlinks, digest"]:::later

    classDef done fill:#14532d,stroke:#34d399,color:#ecfdf5
    classDef next fill:#3b2a12,stroke:#f59e0b,color:#fef3c7
    classDef later fill:#0f172a,stroke:#334155,color:#cbd5e1
```

## Phase 0: fork and verify (done)

| Item                                                   | Result                                                                                              |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Fork at OpenSEO v0.1.33 with an `upstream` remote      | Done                                                                                                |
| Baseline checks on the untouched fork                  | `ci:check` clean, 2,139 of 2,139 tests passing                                                      |
| The 5-minute scheduler fires inside the Docker edition | Seen in the runtime log at two consecutive ticks                                                    |
| No telemetry leaves a Docker install                   | Confirmed in config and with a live connection check                                                |
| MCP server answers over the Docker stack               | 85 tools listed, `list_projects` answered                                                           |
| `DATAFORSEO_BASE_URL` for the free sandbox             | Shipped in [PR #1](https://github.com/divisingh19988-gif/geo-autopilot/pull/1), 2,141 tests passing |

## MVP: WordPress content autopilot (next)

- Slack channel per project with two events: **draft ready** and **autopilot failure**.
- Autopilot status card: last scheduler tick, next jobs, spend this month.
- WordPress connection with a **capability check**: whether your WordPress user can accept schema markup and SEO meta fields, shown before any writing starts.
- Content autopilot end to end: pick, research, draft, [quality gate](SAFETY.md#the-quality-gate), CMS draft, approval, CMS sync, and the after-publish steps (IndexNow, rank tracking, AI visibility tracking).
- MCP tools for content, plus two agent skills: `autopilot-setup` and `content-review`.
- The fork's own Docker image on GitHub Container Registry.

## Release 2: more CMSs, change alerts

- Ghost and Webflow connections.
- Alerts for rank drops, keywords leaving the top 10, AI citations lost or gained, a new competitor cited, lost referring domains and new critical audit issues.
- Noise control: one message per run, changes must persist across two runs (or be large), a daily cap per project.

## Release 3: the rest of the autopilot

- Scheduled site audits, with the difference from the last audit.
- Weekly backlink snapshots, with new and lost referring domains.
- A weekly digest report built from data alone: rank movers, AI visibility trend, links, audit changes, content shipped, spend.
- A daily DataForSEO balance check.
- Agent skills: `geo-optimize-page` and `weekly-seo-geo-review`.

## Later

Refreshing pages that are losing traffic, adding links from older pages to new posts, featured image generation and an in-app editor. Until then, the `geo-optimize-page` skill handles refreshes on request.
