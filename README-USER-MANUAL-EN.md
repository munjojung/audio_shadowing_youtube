# Shadowing Player Pro User Manual (English)

As of 2026-12-20

## Learner guide

1. Open [Shadowing Player Pro](https://shadowing-player-pro.vercel.app/). Today's lesson in Korea Standard Time is assigned automatically.
2. Use the existing playback controls to listen, follow captions, and use the existing shadowing features. Follow the on-screen instructions for other existing controls.
3. To review the previous day, open [Review](https://shadowing-player-pro.vercel.app/review.html). It uses the previous day's finalized lesson and published questions with the existing Review submission and result flow.
4. Today's content is assigned automatically. After today's first normal learner content request, an administrator cannot change that date's assignment. Returning later uses the same daily assignment.

## Administrator guide

Administrator pages use the existing administrator authentication and session. Keep authentication information private.

### A. Learning calendar

1. Open the [Monthly learning operations calendar](https://shadowing-player-pro.vercel.app/admin-calendar.html).
2. Navigate to the month and select the required date.
3. In that date's learning section, choose **일일 콘텐츠 관리** (Daily content management). The selected date and associated schedule ID are passed along.
4. If Review is published, choose **Review 화면 열기 (읽기 전용)** (Open Review, read-only). The monthly calendar is hidden only in administrator read-only mode; the ordinary learner Review calendar remains.
5. Read-only Review does not change learner progress/analytics and does not finalize content or set an edit lock.

### B. Daily content management

1. Open [날짜별 추천 · 확정 관리](https://shadowing-player-pro.vercel.app/admin-daily.html) (Daily recommendation and finalization). Administrator authentication is required.
2. Select **학습 날짜 (한국시간)** (Learning date, Korea time). **일정 ID** (Schedule ID) defaults to the latest registered schedule; it can be explicitly changed.
3. Choose **추천 조회** (Load recommendation) to view content, **선정 방식** (Selection source), **확정** (Finalized), **Study Guide** version, and **편집 잠금** (Edit lock). Existing finalized history takes priority.
4. On an editable date, select **추천 콘텐츠** (Recommended content), optionally enter **변경 사유 (선택)** (Change reason, optional), then choose **수동 지정 저장** (Save manual assignment).
5. **수동 지정 해제** (Clear manual assignment) asks for confirmation, then deletes that date's manual override and its unlocked history row. Subsequent lookup follows schedule rules.
6. **이 날짜 추천 확정** (Finalize this date's recommendation) saves an unfinalized recommendation to history. Finalization alone does not lock editing; check **편집 잠금** separately.

The latest registered schedule is the admin default. Learner delivery uses the latest **enabled** schedule, so a newly registered but disabled schedule is not automatically delivered.

| Date state | Finalized | Edit lock | Manual override |
|---|---|---|---|
| Past date | Finalized if history exists; otherwise may be unfinalized | Depends on history | Not permitted |
| Today before first normal learner request | Unfinalized or prefinalized | Normally open | Permitted while unlocked |
| Today after first normal learner request | Finalized | Locked | Not permitted |
| Finalized future date | Finalized | Open until first delivery | Permitted while unlocked |
| Outside current Rolling30 window | May be unfinalized | Only if history exists and is locked | Future date permitted while unlocked |

Past and locked dates cannot be changed. **Finalized** and **edit-locked** are separate states. A future date may be finalized and still editable. The first normal learner request atomically locks today's assignment.

### C. Learning schedule management

1. Open [학습 일정 관리](https://shadowing-player-pro.vercel.app/admin-schedules.html) (Learning schedule management).
2. Review schedule name, mode, start date, contents, and enabled/disabled status. Modes are **Rotation**, **Weekly**, and **Interval**. Rotation advances through configured content order each day.
3. Activation prefinalizes eligible dates from today through the next 29 days. Do not disable and re-enable an active schedule just to extend Rolling30.

### D. Rolling30 operations

The window uses Korea Standard Time and includes today plus the next 29 calendar days. A normal learner daily content request checks the window and fills missing eligible dates. Without a learner request, automatic extension does not happen during that period. The next normal request fills missing eligible dates; missing past dates are not reconstructed automatically.

- Request on 2026-12-20: Dec 20 through Jan 18, 2027.
- Next request on Dec 21: preserve the existing 29 dates and add Jan 19.
- Next request on Dec 23: preserve the existing 27 dates and add Jan 19–21.
- After 30 or more days without a request: initialize the current eligible 30-day window, preserve historical assignments, and do not backfill missing past dates.

## Current Production acceptance

The 2026-12-20 Production release was confirmed Ready with the Production Alias. Actual date rollover, automatic extension, and first learner-request locking on 2026-12-21 are pending. Do not mark them complete until actual Production evidence is recorded.
