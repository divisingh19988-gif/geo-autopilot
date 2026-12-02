# Syncing with upstream OpenSEO

geo-autopilot pulls in OpenSEO releases about once a month. Upstream moves fast (about 1,200 commits in its first ten months), so the fork is built to make merges routine.

```mermaid
%%{init: {'gitGraph': {'mainBranchName': 'openseo'}}}%%
gitGraph
    commit id: "OpenSEO v0.1.33"
    branch geo-autopilot
    commit id: "sandbox mode"
    commit id: "README + docs"
    checkout openseo
    commit id: "upstream fixes"
    commit id: "OpenSEO v0.1.34"
    checkout geo-autopilot
    merge openseo id: "monthly sync"
    commit id: "MVP"
```

## How the fork stays mergeable

- **New code in new folders.** Autopilot features live in their own feature folders, schema files and docs folder. See [ARCHITECTURE](ARCHITECTURE.md#where-the-new-code-lives).
- **Small, known touch points** in shared files: the cron list, workflow exports, the wrangler `workflows` lists, MCP tool registration, the plugin skill list and navigation.
- **No rebrand inside the app.** The UI keeps OpenSEO's naming, because renaming about 1,700 strings would conflict with every upstream change.
- **The README is the fork's own.** On a conflict in `README.md`, keep the fork's version and check upstream's for anything worth adding to the docs here.

## Migrations

Both projects number database migrations in one sequence (`drizzle/sqlite/0075_...` plus a journal), so an upstream release can take a number the fork already used. Fork migrations are written to be safe to run twice (`CREATE TABLE IF NOT EXISTS`, guarded column additions). After a merge they can be renumbered after upstream's without breaking an install that already applied them.

## The routine

```bash
git fetch upstream
git switch -c sync/openseo-vX.Y.Z
git merge upstream/main
# resolve conflicts: README.md keeps the fork's version
pnpm install --frozen-lockfile
pnpm db:generate        # only if migration numbers collided
pnpm run ci:check && pnpm test
```

Then build and boot the Docker edition, confirm two scheduler ticks in the runtime log, and open a pull request in the fork.
