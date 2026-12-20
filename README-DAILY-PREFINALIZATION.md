# Daily content finalization and Rolling30 handoff

Status date: 2026-12-20. This is the current development and operations handoff for Shadowing Player Pro. Apply the Production-centered standard in `AGENTS.md`. Unrelated project READMEs remain untouched.

## Completed baseline

- Admin calendar date selection opens `/admin-daily.html?date=...&scheduleId=...`, carrying selected date and associated schedule ID. The Review link reuses `review-calendar.html` in admin readonly mode. The calendar is hidden only in valid admin readonly Review mode; ordinary learner Review UI remains. Readonly access does not change learner progress/analytics, finalize a day, or lock editing.
- Admin daily management defaults to the latest registered schedule and supports explicit selection. Learner delivery uses the latest enabled schedule; schedule ID 2 is not hardcoded. Existing rotation, weekly/interval modes and manual override remain.
- Finalization and edit locking are independent. A finalized future assignment remains editable. Today's assignment stays editable until its first normal learner content delivery, which atomically locks it. Past and locked dates cannot be manually changed. Existing finalized assignments and Study Guide versions are preserved. Admin GET/readonly requests do not finalize or lock.
- Initial 30-day prefinalization reused active schedule ID 2. No schedule was created or disabled; existing activation and admin schedule PATCH/authentication/CSRF mechanisms were reused; no endpoint was added. Verified: 30 finalized, 29 editable, 1 locked, 2026-12-20 through 2027-01-18. Do not repeat this initialization.

## Database migration (complete; do not repeat)

Production is the existing Neon PostgreSQL database, project `shadowing-player-pro-db`, branch `main`, database `neondb`. `sql/003_daily_edit_lock.sql` added nullable `daily_content_history.edit_locked_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`. The default protects legacy application inserts during deployment compatibility transitions; future prefinalization explicitly inserts NULL; the first normal learner request sets the lock. Existing finalized history is preserved. No additional migration is required for Rolling30.

A manual Neon snapshot preceded migration at 2026-12-20 09:56:05 UTC / 18:56:05 KST. Migration succeeded; initial verification found 23 history rows and 23 locked rows. Incorrect legacy future locks on Dec 21 and Dec 28 were corrected with a narrowly scoped SQL update; today's existing lock was preserved and assigned content did not change. Do not repeat migration or correction. Portability caveat: on another existing database the migration may lock legacy future rows. Review date-sensitive legacy locking before a future migration. SQL was not changed in this documentation task.

## Rolling30 implementation

The policy uses Asia/Seoul dates, today through today + 29 days. A normal learner daily content request verifies the rolling window. Existing schedule activation also prefinalizes its eligible window. There is no Cron/background scheduler: without a qualifying learner request, the window does not extend. The next normal request fills missing eligible dates in the current window; missing past dates are never automatically backfilled.

- Window on 2026-12-20: Dec 20–Jan 18.
- Next request Dec 21: preserve 29 existing dates; add Jan 19.
- Next request Dec 23: preserve 27 existing dates; add Jan 19–21.
- Gap of 30+ days: initialize the current eligible 30-day window, preserve historical assignments, and do not backfill missing past dates.

One history range query checks the window. If complete, there is no extra schedule or override lookup for filling, assignment recalculation, or history insert. Only missing eligible dates are processed, in ascending order, via existing `finalizeDay` and rotation logic. Preserve history, manual overrides, selection sources, Study Guide versions, indexes, constraints, transactions, and date-scoped advisory locks. No memory cache, Redis, or other cache is used.

Today's finalize-and-lock transaction commits before future fill. Future fill is a separate awaited transaction; connection/transaction failure must not invalidate today's successful learner response. No unawaited serverless background work. Existing date locks are preserved and concurrent administrator changes must not be overwritten.

Limitations: a large missing window may issue multiple queries and hold multiple date locks until commit. Real PostgreSQL concurrency and long-gap transaction latency have not been measured. Mocked concurrency tests do not prove real PostgreSQL concurrency.

## Implementation and Git history

Relevant history: `cde91fb` automatic finalization/latest schedule; `8c17563` hide calendar in admin readonly Review; `b557ad4` calendar lesson-to-daily links; `23fc1d3` separate finalization from learner edit locking; `79ad5f5` Rolling30.

Edit-lock release: `23fc1d3`. Rolling30 release: `79ad5f5`, full SHA `79ad5f56c31c9849110a38f4b39314dc0d39a0ae`.

Actual changed-file history:

- `79ad5f5` changed `README-DAILY-PREFINALIZATION.md`, `api/today-recommendation.js`, `lib/admin-handlers/admin-daily.js`, `tests/daily-finalization.test.cjs`, and added `tests/daily-handler-rolling.test.cjs`, `tests/daily-window.test.cjs`.
- `23fc1d3` changed `admin-calendar.html`, `admin-daily.html`, `api/admin-calendar.js`, `api/today-recommendation.js`, `lib/admin-handlers/admin-daily.js`, `lib/admin-handlers/admin-schedules.js`, `tests/daily-finalization.test.cjs`, `tests/review-calendar.test.cjs`, and added `sql/003_daily_edit_lock.sql`.
- Earlier related UI commits changed `review-calendar.html`, `api/review-calendar.js`, and calendar/player navigation. Not every related file changed in the final Rolling30 commit.

Reuse `lib/admin-handlers/admin-daily.js` (`finalizeDay`, `prefinalizeWindow`), `lib/admin-handlers/admin-schedules.js` activation, `api/today-recommendation.js` learner delivery, `api/admin-calendar.js`, `api/review-calendar.js`, and `admin-calendar.html`, `admin-daily.html`, `review-calendar.html`, `admin-schedules.html`, `index.html`. Reuse schema, locks, override semantics, and focused tests: `tests/daily-finalization.test.cjs`, `tests/daily-handler-rolling.test.cjs`, `tests/daily-window.test.cjs`, and `tests/review-calendar.test.cjs`. The migration is `sql/003_daily_edit_lock.sql`. Do not redevelop finalization, duplicate rotation, create another Review implementation, repeat migration/initial prefinalization, add unnecessary caching or Cron, or create a separate DEV environment without explicit approval.

## Production deployment

Project `shadowing-player-pro`; Vercel team `dicdaejeon-8072`; GitHub repository `munjojung/audio_shadowing_youtube`. Production commit `79ad5f5`. Deployment ID `dpl_4Ef6kgMkDGGHCSiZbdKpWahxazYA`; deployment URL https://shadowing-player-lu8ebz0v2-dicdaejeon-8072.vercel.app; Production URL https://shadowing-player-pro.vercel.app. Created 2026-12-20 20:11:11 KST; target Production; Ready; build 11 seconds. GitHub `main` and local HEAD matched. Vercel inspect confirmed Production Alias; it did not directly display deployed source commit SHA.

## Completed verification

- Focused source and mocked handler tests: 20/20 PASS; JavaScript syntax checks PASS; Git diff check PASS.
- Production deployment and Production Alias PASS.
- Production user acceptance 4/4 PASS: today's lesson loads/plays; yesterday's Review opens; future date finalized with open edit lock; future manual override save is enabled.
- Production DB state verification 5/5 PASS: 30 finalized, 29 editable, 1 locked, 2026-12-20 through 2027-01-18.

`IMPLEMENTATION_COMPLETE=YES`; `PRODUCTION_DEPLOYMENT_COMPLETE=YES`; `CURRENT_DAY_ACCEPTANCE=PASS`; `DATE_ROLLOVER_ACCEPTANCE=PENDING`.

Not verified: actual calendar rollover/automatic extension; first learner delivery lock after rollover; actual future manual override save during final Production acceptance; real PostgreSQL concurrency; long-gap transaction latency. Existing analytics and CSV regression failures were not conclusively isolated with independent baseline execution. The entire regression suite did not pass and must not be described as passing.

## Pending Production acceptance: 2026-12-21

Keep pending until actual Production results are recorded. No PowerShell development command, Codex execution, migration, or manual redeployment is needed.

1. In Chrome Incognito open https://shadowing-player-pro.vercel.app/, confirm the Dec 21 lesson loads and audio plays normally.
2. In existing Neon SQL Editor select project `shadowing-player-pro-db`, branch `main`, database `neondb`. Run this read-only query:

```sql
SELECT
    COUNT(*) AS finalized_days,
    COUNT(*) FILTER (WHERE edit_locked_at IS NULL) AS editable_days,
    COUNT(edit_locked_at) AS locked_days,
    MIN(learning_date) AS first_date,
    MAX(learning_date) AS last_date
FROM daily_content_history
WHERE learning_date BETWEEN
    (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date
    AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date + 29;
```

Expected after a qualifying Dec 21 learner request: `30, 29, 1, 2026-12-21, 2027-01-19`.

3. Run the read-only exact-date check:

```sql
SELECT learning_date, content_id, edit_locked_at
FROM daily_content_history
WHERE learning_date IN (DATE '2026-12-21', DATE '2027-01-19')
ORDER BY learning_date;
```

Expected: Dec 21 exists with non-NULL `edit_locked_at`; Jan 19 exists with NULL `edit_locked_at` and is a newly finalized future assignment. Do not delete/change Production history to simulate rollover. Record actual results before changing status to PASS.

## Production-centered operations and next-session handoff

`AGENTS.md` is the governing standard: preserve this release worktree and Shadowing Friends separation; use PowerShell, `codex.cmd`, existing GitHub `main`, Vercel Production, Neon, R2, scripts, secrets, and controls. Implement and focus-verify locally before Production. GitHub push triggers automatic deployment; verify through existing Vercel CLI and do not redeploy manually. Production DB verification is read-only by default. Explicit approval is required for direct SQL writes, schema/data changes, destructive actions, and sensitive configuration changes. Snapshot approved risky changes; verify target and result; preserve compatibility/data; never casually restore a branch. Do not repeat diagnostics, secret setup, migration, or initialization. Do not modify Shadowing Friends or apply Travel Story Studio ENV0 policy.

Reuse `ops/env-check.ps1`, `ops/env-sync.ps1`, `ops/production-check.ps1`, `ops/env.schema.json`, and `ops/services.json` as documented. Start from release `79ad5f5`, read the guidance and relevant source before work, and reuse finalization, rotation, schedule activation, override, Review, locking, and deployment behavior. Completed migration and initial 30-day initialization must not be repeated. Keep rollover acceptance pending until real evidence is recorded.
