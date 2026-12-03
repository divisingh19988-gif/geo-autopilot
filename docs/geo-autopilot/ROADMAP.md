# Roadmap

Everything planned for geo-autopilot is built. One step remains to prove live: a real content run, which needs a DataForSEO key and an OpenRouter key.

```mermaid
flowchart LR
    P0["Phase 0<br/>fork + verify"]:::done --> MVP["MVP<br/>WordPress content autopilot<br/>with approval"]:::done
    MVP --> R2["Release 2<br/>Ghost, Webflow,<br/>change alerts"]:::done
    R2 --> R3["Release 3<br/>scheduled audits,<br/>backlinks, digest"]:::done
    R3 --> LIVE["Live content run<br/>with real keys"]:::next

    classDef done fill:#14532d,stroke:#34d399,color:#ecfdf5
    classDef next fill:#3b2a12,stroke:#f59e0b,color:#fef3c7
```

## How it was verified

| Check                                                        | Result                                                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `pnpm ci:check` (format, dead code, types, lint, skill sync) | clean                                                                                               |
| `pnpm test`                                                  | 2,239 of 2,239 passing                                                                              |
| Migration applied twice in a test                            | second run changes nothing                                                                          |
| Fork's Docker image built and run on an existing install     | `0076_geo_autopilot.sql` applied, runtime healthy                                                   |
| MCP over the Docker stack                                    | all 12 autopilot tools listed and driven (97 tools in total)                                        |
| WordPress adapter against a real WordPress                   | admin keeps schema markup, an author's is stripped, a human edit survives scheduling and publishing |
| Scheduled audit                                              | the scheduler started a real audit on its own and it completed                                      |
| Backlink monitoring without DataForSEO                       | fails with a clear alert in the change feed                                                         |
| Autopilot page                                               | driven in a headless browser against the dev server                                                 |

A real WordPress run found one bug the mocks could not: publishing a post that was already scheduled for the future left it scheduled. It is fixed and covered by a test.

## Phase 0: fork and verify

The fork at OpenSEO v0.1.33, a free DataForSEO sandbox mode (`DATAFORSEO_BASE_URL`), proof that the scheduler runs in the Docker edition, and proof that no telemetry leaves a Docker install.

## MVP: WordPress content autopilot

- Content autopilot: pick a topic the site doesn't cover, research the live Google results, brief, draft, [quality gate](SAFETY.md#the-quality-gate) with one rewrite, CMS draft, approval by an owner or admin, CMS sync, IndexNow and rank tracking after publishing.
- WordPress connection with a capability readout.
- Slack alerts with per-group switches, a daily cap and dead-webhook handling.
- The Autopilot page: status, readiness, review queue, settings, CMS, Slack, recent alerts.
- MCP tools and the `autopilot-setup` and `content-review` skills.
- The fork's own Docker image workflow.

## Release 2: more CMSs and change alerts

- Ghost and Webflow connections (tested with mocked APIs; no live accounts yet).
- Alerts for rank drops that persist, keywords leaving the top 10, AI citations lost or gained, new competitors cited.

## Release 3: the rest of the autopilot

- Scheduled site audits, with alerts for new critical issue types.
- Weekly backlink monitoring into OpenSEO's `backlink_snapshots`, with alerts for domains gained or lost.
- A weekly digest report built from data alone, every Monday.
- A daily DataForSEO balance check.
- The `geo-optimize-page` and `weekly-seo-geo-review` skills.

## Next

1. **A live content run** with a DataForSEO key and an OpenRouter key: one draft end to end, then tune the prompts and the quality gate on real output.
2. Live checks with a real Ghost site, a Webflow site and a Slack webhook.
3. Adding a published post's topic to AI visibility tracking automatically. Today a topic is tracked there only when it came from a tracked prompt.
4. Refreshing pages that are losing traffic, links from older pages to new posts, featured images, and an in-app editor.
