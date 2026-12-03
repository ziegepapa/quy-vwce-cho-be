# Price workflow: reliable external dispatch

## Why this exists

The scheduled price workflow has been observed arriving hours after its scheduled local time. GitHub documents that scheduled events can be delayed or dropped during high Actions load; timezone-aware cron syntax does not guarantee exact start time. This repository already exposes `workflow_dispatch`, so an external scheduler can trigger the same idempotent workflow without changing how quotes are validated or published.

This is a trigger fallback, not a live-price API. The price bot still selects the latest usable **closed** Xetra session; a successful run before the current session closes should not invent an intraday close.

## One-time setup on a trusted runner

1. Create a **fine-grained personal access token** scoped to this repository only, with **Actions: Read and write**. Keep it separate from `PRICE_BOT_TOKEN`; that secret is used by the price workflow for contents/PR operations.
2. Put the token in a root/user-readable-only environment file on the runner. Do not commit it, print it, paste it into a command line, or reuse the bot's contents-writing token.
3. Check out this repository on the runner and set `PRICE_WORKFLOW_DISPATCH_TOKEN` in the scheduler's protected environment.
4. Test one manual dispatch by running `node scripts/dispatch-price-workflow.mjs`. The script only confirms that GitHub accepted the dispatch request; inspect Actions for the actual job conclusion.

The script uses GitHub's official `workflow_dispatch` endpoint and sends only `{ "ref": "main" }`. A missing/insufficient token fails closed; token values are never logged.

## Suggested schedule (Europe/Berlin)

Configure an external scheduler, if separately authorized, with the explicit timezone `Europe/Berlin`:
- Monday–Friday at **19:25** or later: post-close dispatch only.
- Do not dispatch at 08:25. The runtime Berlin clock now refuses any publication before 18:00.
- GitHub cron is UTC `17 17-21 * * 1-5` (18:17–22:17 winter / 19:17–23:17 summer).

These are retry opportunities, not a promise that the price source has already published a new session. The existing GitHub schedule can remain as a fallback. Duplicate runs are expected to be safe, but a successful run now requires both ETFs at the expected closed session and matching economic data on main and cache-busted live Pages. An accepted dispatch is not successful publication. Error labels distinguish EARLY_RUN, SOURCE_ERROR, MISSING_CLOSED_SESSION, UNPUBLISHED_MAIN and UNPUBLISHED_PAGES. Onvista fallback requires aligned, zoned timestamps in the regular closing window (17:30–18:00, with the official 2026-12-30 early-close exception); review future special exchange close announcements before their affected sessions. Timestamp validation does not independently prove the official auction price. If the workflow is busy, a dispatched run can still wait behind the existing concurrency group.

## What the app can display

The PWA downloads the published `/data/quotes.json`; it does not execute this dispatch script or contact the price providers directly. The timeline distinguishes the local record timestamp, market session (`asOf`), and published bot fetch timestamp (`fetchedAt`). If an economically identical fetch is intentionally not published, the UI cannot truthfully show it as a new published feed timestamp.
