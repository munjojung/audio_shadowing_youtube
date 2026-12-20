# Daily content prefinalization

On a normal learner recommendation request, the application maintains finalized
assignments for the current Korea Standard Time (KST) date through the next 29
calendar dates. One range query checks the window; only missing, eligible dates
are passed to the shared `finalizeDay` resolver. Existing finalized assignments,
manual overrides, selection metadata, guide versions, and locks remain intact.

New future history rows explicitly have `edit_locked_at = NULL`. The first
learner delivery of the current date keeps the existing date-scoped advisory
lock and atomic finalization plus edit-lock transaction. Future fill happens in
a separate transaction after today's response has been secured. Failures are
logged and retried on a later learner request; they do not fail a valid current
day delivery.

The rolling window uses the latest enabled schedule and its start date, and the
existing published-content and published-Study-Guide selection rules. It is
request driven, so a period without learner requests can leave dates unfilled
until the next request. It never backfills past dates. Admin readonly requests,
schedule previews, review requests, and analytics do not trigger it. Schedule
activation keeps its existing 30-day prefinalization behavior.

Operational acceptance should confirm a complete window causes no inserts,
missing dates alone are inserted, future rows remain editable, today's first
delivery locks atomically, concurrent requests do not duplicate dates, and a
simulated future-fill failure still returns today's valid assignment. No live
database access is needed for the focused mocked tests.
