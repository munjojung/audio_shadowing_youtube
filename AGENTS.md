# Shadowing Player Pro development and operations

Effective date: 2026-12-20

This guidance applies only to Shadowing Player Pro in `C:\python_workspace\shadowing-review-calendar-release`. Preserve the separate Shadowing Friends worktree at `C:\python_workspace\audio_shadowing_youtube`; never modify, reset, stash, clean, or otherwise interfere with it. Do not apply Travel Story Studio ENV0 policies.

## Approved environment and workflow

Reuse Native Windows PowerShell, `codex.cmd`, existing GitHub repository `munjojung/audio_shadowing_youtube` and `main`, Vercel Production project `shadowing-player-pro` under team `dicdaejeon-8072`, existing Neon PostgreSQL Production, Cloudflare R2, operational scripts, environment variables, secrets, authentication, and security controls. Do not create separate DEV deployment/database/infrastructure or a new environment-management system without explicit approval.

For future work:

1. Review this file, development history/status, relevant READMEs, operations docs, manuals, source, and successful procedures.
2. Reuse existing functions, components, APIs, schema, indexes, scripts, and procedures; identify the minimum change scope.
3. Change source in this release worktree. Run focused mocked tests, relevant regression tests, syntax checks, and `git diff --check`; fix defects introduced by the change. Avoid unrelated refactoring, repeated diagnostics, unnecessary full suites, and duplicate implementation.
4. Minimize intermediate approvals for already approved-scope work.
5. Codex handles approved source, focused verification, and documentation only. Native PowerShell handles Git staging/commit/push and operational commands. Use English implementation instructions and UTF-8 PowerShell here-strings/stdin for long prompts. Standard pattern: `$prompt | codex.cmd exec --sandbox danger-full-access -o $result -`. Preserve result-file reporting. Do not use unsupported `--ask-for-approval` options.
6. Commit approved changes and push to GitHub `main` using Native PowerShell. Existing integration triggers Vercel Production automatically; do not manually duplicate deployment. Reuse `vercel.cmd ls`, `vercel.cmd inspect`, and project/team scope. Confirm project, Production target, Ready status, Production Alias, and GitHub commit consistency.
7. Perform actual Production functional acceptance and read-only verification of relevant Production DB state. Record results, risks, pending items, then update development history, operations docs, and Korean/English manuals.

Production-centered development means local implementation and focused verification before Production release and acceptance. It does not mean editing unverified application code directly in Production.

## Database and security

- Production database verification is read-only by default. Normal approved app workflows may perform their intended writes.
- Direct SQL writes, schema changes, data corrections, destructive operations, and sensitive configuration changes require explicit approval.
- Before an approved migration or risky Production data change, create a snapshot, verify the exact target, preserve application compatibility, and verify the result.
- Do not repeat completed migrations, casually restore an entire branch, or affect unrelated Shadowing Friends data.
- Do not expose credentials/secrets or recreate existing secrets unnecessarily. Reuse existing environment-management procedures.
- Distinguish normal application-driven writes, read-only operational verification, and explicitly approved database maintenance.

## Deployment and recovery

Use GitHub `main` and its Vercel Production automatic deployment. Verify Ready and Production Alias. For recovery inspect successful procedures first, reuse operational scripts, identify the actual defect before changing infrastructure/configuration, preserve Production data, and avoid rebuilding completed infrastructure or repeating diagnostics/secret provisioning without a specific reason.

## Daily content invariants

Reuse `finalizeDay`, existing rotation, schedule activation, override mechanism, history schema, and date-scoped locks. Finalized and edit-locked are separate: future finalized rows remain editable; first normal learner delivery atomically locks today's assignment. Admin GET/readonly does not finalize or lock. Reuse `review-calendar.html`; do not create another Review implementation. Rolling30 uses Asia/Seoul today plus 29 days, is request-driven and awaited, and has no Cron/background scheduler. Preserve existing assignments, overrides, selection sources, Study Guide versions, and concurrent admin changes. Do not add caching. Do not repeat the edit-lock migration or initial 30-day prefinalization.

See `README-DAILY-PREFINALIZATION.md` for release/deployment history, migration, Rolling30, verification, limitations, and pending 2026-12-21 rollover acceptance. Preserve Shadowing Friends separation.
