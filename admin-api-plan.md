# Admin API — Plan & Build Flow

This document is the single source of truth for building the **admin-facing REST APIs** for the lemmido booking system. It is derived from [`datamodel.md`](./datamodel.md) (the scoped booking flow) and [`slot_check.md`](./slot_check.md) (the helper scheduling rules).

Everything here is scoped to what an **admin** needs. Customer and employee APIs are out of scope.

---

## 0. Current state

The scheduling/availability foundation and the full admin endpoint surface are built, including auth, validation and locking. What's left is outside the admin API itself (see §10).

| Piece | Status | Location |
|---|---|---|
| Rule engine (R2–R5, pure functions) | ✅ done | `packages/shared/src/slot-check.ts` |
| Slot grid + time conversion (R1, R9) | ✅ done | `packages/shared/src/booking-times.ts` |
| Shared constants (notice, cap, timezone) | ✅ done | `packages/shared/src/index.ts` |
| Availability queries (`findAvailableHelpers`, `checkHelperAvailability`, `freeStartTimes`) | ✅ done | `apps/api/src/helper-availability.ts` |
| Customer calendar endpoints | ✅ done | `apps/api/src/routes/bookings.ts` |
| `apps/api` scaffold (Hono server, `/health`, CORS) | ✅ done | `apps/api/src/index.ts` |
| **Admin endpoints** (dashboard, approve/deny, helper, alerts, extra bills, cancel) | ✅ done | `apps/api/src/routes/admin.ts` |
| Admin auth middleware (JWT + `role = admin`) | ✅ done | `apps/api/src/auth.ts`, `adminRoutes.use` in `admin.ts` |
| Zod request validation | ✅ done | `apps/api/src/routes/admin.schemas.ts` |
| Row locking on assignment (R8) | ✅ done | `lockActiveHelper` in `helper-availability.ts`, `.for("update")` in `admin.ts` |
| `{ error: { code, message } }` error shape | ✅ done | `adminError` in `admin.ts` |

---

## 1. What the admin does (from the data model)

The admin has five jobs:

1. **View dashboards** — approved bookings, requests to approve, cancelled bookings, extra bills, and alerts.
2. **Approve or deny** requests (path B) — approve with a quote *and* a chosen helper; deny with a reason.
3. **Manage helpers** — change the helper on any open booking.
4. **Resolve alerts** — when a job runs over, reassign or cancel the next appointment, or dismiss the alert.
5. **Handle extra bills** — waive an unpaid overrun bill.

The admin **never** auto-assigns; they always pick from the "available helpers" list.

---

## 2. Architecture & where the code lives

| Concern | Location |
|---|---|
| DB models (tables/enums) | `packages/db/src/schema/*` |
| DB connection | `packages/db/src/client.ts` (`db`, `pool`) |
| Scheduling rule engine | `packages/shared/src/slot-check.ts` |
| Slot grid / time utilities | `packages/shared/src/booking-times.ts` |
| Availability queries | `apps/api/src/helper-availability.ts` |
| REST API | `apps/api` (Hono) |
| WebSocket realtime | `apps/realtime` (existing, unrelated) |

The API is a separate runnable app (the realtime app is WebSocket-only). It imports the shared DB and rule engine:

```ts
import { db, users, bookings, adminAlerts } from "@lemmido/db";
import { checkSchedule, zonedTimeToUtc, BUSINESS_TIMEZONE } from "@lemmido/shared";
```

### Framework choice

**Hono** (`hono` + `@hono/node-server`) — this is already scaffolded in `apps/api`. The earlier draft considered Fastify/Express; Hono won and is in use.

### API conventions

- Routes are mounted at `/admin/*` on the API host (no `/api` prefix; Caddy proxies `API_DOMAIN` straight to the api service).
- Admin routes require `Authorization: Bearer <jwt>` (see §6.1).
- JWT must contain the user id in `sub` and be verifiable with the shared `JWT_SECRET`.
- Request/response bodies are JSON, validated with **zod**.
- Error shape: `{ "error": { "code": "HELPER_NOT_AVAILABLE", "message": "..." } }`.
- Common status codes:
  - `200` success, `201` created
  - `400` validation error, `401` unauthenticated, `403` not admin, `404` not found
  - `409` conflict (e.g. helper no longer free, booking not in a valid state)

---

## 3. Prerequisites & local setup

1. Docker Desktop installed and running.
2. From `lemmido_backend/`:
   ```
   docker compose up -d        # start Postgres
   pnpm db:migrate             # create tables/enums
   pnpm db:seed                # optional sample data
   ```
3. `apps/api` reads `DATABASE_URL`, `API_PORT` (default `8081`) and `WEB_ORIGIN` (CORS). Run it with:
   ```
   pnpm --filter api dev
   ```

---

## 4. Scheduling rules (the foundation that just landed)

The helper-scheduling rules live in [`slot_check.md`](./slot_check.md) and are implemented in `packages/shared/src/slot-check.ts` as pure functions with no DB access.

| Rule | Limit | In code |
|---|---|---|
| R1 Slot grid | Starts/ends on :00/:30; task 30 min–9h | `booking-times.ts` |
| R2 Gap | ≥1h between two tasks of the same helper | `checkGap` |
| R3 Daily cap | ≤9h work in any 24h | `checkDailyCap` |
| R4 Shift span | ≤12h from first start to last end (8h break) | `checkShiftSpan` |
| R5 Weekly | ≤40h work in any 7d + a 24h break | `checkWeeklyCap`, `checkWeeklyRest` |
| R6 Validate every change | re-check R1–R5 ±7 days | `checkHelperAvailability` (±7d lookaround) on admin assignment |
| R7 Overruns | use actual end, re-check later tasks | not yet wired |
| R8 Concurrency | one transaction, lock per helper | `lockActiveHelper` + booking `FOR UPDATE` (admin assignment) |
| R9 Time | UTC arithmetic, local time display only | `zonedTimeToUtc` |
| R10 Overrides | authorised role only, with reason + review | not yet wired |

The pure function entry point:

```ts
checkSchedule(candidate: Task, tasks: Task[]): Violation[]
```

---

## 5. Availability (already built, replaces the old SQL query)

`apps/api/src/helper-availability.ts` provides three functions the admin endpoints will reuse:

```ts
checkHelperAvailability(helperId, candidate, executor?): Promise<Violation[]>
findAvailableHelpers(candidate, executor?): Promise<{ id, name }[]>
freeStartTimes(fromDay, toDay, taskMs, { firstOnly, executor }?): Promise<Map<string, string[]>>
```

Key facts:

- `findAvailableHelpers` returns **active** helpers (`role = employee`, `deactivated_at IS NULL`) ordered by `users.id`, filtered to those with no `checkSchedule` violations.
- `executor` is `Pick<typeof db, "select">` so the same check runs inside the assignment transaction (R8).
- `lockActiveHelper(executor, helperId)` takes `SELECT … FOR UPDATE` on the helper's `users` row and returns `false` if the id isn't an active employee. Admin assignment calls it before `checkHelperAvailability`, so two assignments to the same helper are serialised.
- Availability is derived from the helper's open bookings (`bookingsAreOpen`) that reach into the candidate's window; `blocked_until` is **not** used for scheduling — breaks are derived from tasks (`slot_check.md` "Breaks are derived, not stored").

> Note: the earlier draft sorted helpers by fewest booked hours that week. The current implementation sorts by `users.id`. If the "fewest hours first" ordering is still wanted, it is a small follow-up.

The customer calendar endpoints already sitting on this foundation (`apps/api/src/routes/bookings.ts`):

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/bookings/full-dates?from&to` | Days at `MAX_BOOKINGS_PER_DAY` open bookings |
| `GET` | `/bookings/unavailable-dates?from&to&taskMinutes` | Days with no free start time |
| `GET` | `/bookings/available-times?date&taskMinutes` | India-time start times that day |
| `POST` | `/bookings/check-availability` | `{ available }` for a specific date/time |

These are **customer** endpoints; the admin layer is below.

---

## 6. Admin foundation

### 6.1 Admin auth middleware ✅

`adminRoutes.use(...)` in `admin.ts` runs before every admin route:

- Verifies the bearer JWT with `jose` (HS256, shared `JWT_SECRET`) via `signedInUserId` → `401 UNAUTHENTICATED` if missing/invalid.
- `userIsAdmin(userId)` looks up `users` by `sub` and requires `role = admin` and `deactivated_at IS NULL` → `403 FORBIDDEN` otherwise.
- Sets `c.set("adminId", userId)`; routes record it in `quoted_by`, `cancelled_by`, `resolved_by`.

The frontend rt-token only sets `sub` (user id), so the role comes from the DB on every request (a role change applies immediately). `signedInAdminId(c)` is also exported for one-off use.

### 6.2 Guarded status transition ✅

Every mutation runs in `db.transaction` and:

1. Reads the booking (or alert) with `FOR UPDATE`, then checks its current status. Concurrent actions on the same row wait and then see the new status (→ `409 INVALID_STATUS` / `404 ALERT_NOT_FOUND`).
2. For assignments (approve, change-helper, alert change-helper) calls `claimHelper`: lock the helper row (`lockActiveHelper`), then `checkHelperAvailability` in the same transaction. Lock order is always booking → helper, so it can't deadlock.

The `dashboard` table was dropped in migration `0007_delete_dashboard`; the dashboard is derived from `bookings` directly.

### 6.3 Zod schemas ✅

`apps/api/src/routes/admin.schemas.ts`: `approveSchema`, `denySchema`, `changeHelperSchema`, `cancelSchema`. A bad or missing body returns `400 VALIDATION` with the first issue's message.

### 6.4 Error codes

| Status | Codes |
|---|---|
| `400` | `VALIDATION`, `OVERRUN_RATE_REQUIRED`, `OVERRUN_RATE_FIXED` (approve) |
| `401` | `UNAUTHENTICATED` |
| `403` | `FORBIDDEN` |
| `404` | `BOOKING_NOT_FOUND`, `ALERT_NOT_FOUND`, `HELPER_NOT_FOUND` |
| `409` | `INVALID_STATUS`, `CONFIRM_DEADLINE_PASSED` (approve after `confirm_by`), `HELPER_NOT_AVAILABLE`, `SAME_HELPER`, `NO_NEXT_APPOINTMENT`, `HOLD_ENDED` (change helper after `pay_by`), `JOB_ENDED` (change helper on a finished job) |
| `500` | `INTERNAL` (admin `onError`) |

---

## 7. Admin endpoint reference (implemented)

All endpoints below are implemented in `apps/api/src/routes/admin.ts`.

### 7.1 Dashboard (read) ✅

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/admin/dashboard` | All dashboard sections + open-alert count |
| `GET` | `/admin/alerts` | Open alerts (header bell), newest first, `next_at_risk` pinned |
| `GET` | `/admin/bookings/:id` | Full booking detail (approve / change-helper screen) |
| `GET` | `/admin/bookings/:id/alerts` | Resolved alert history under a booking |

**`GET /admin/dashboard` response:**
```json
{
  "approved": [ /* approval_status = confirmed; helper_id = null means unassigned */ ],
  "to_be_approved": [ /* approval_status = pending_approval */ ],
  "awaiting_customer": [ /* awaiting_payment, quoted, accepted */ ],
  "cancelled": [ /* approval_status = cancelled */ ],
  "extra_bills": [ /* overrun_status = due */ ],
  "open_alert_count": 3
}
```

### 7.2 Approve / deny (path B) ✅

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/admin/bookings/:id/available-helpers` | Helpers free for that booking |
| `POST` | `/admin/bookings/:id/approve` | Approve with quote + helper |
| `POST` | `/admin/bookings/:id/deny` | Deny with reason |

**`POST .../approve`** body:
```json
{ "quote_amount": 1500, "currency": "INR", "helper_id": "44444444-4444-4444-8444-444444444444" }
```
Does, atomically:
0. Refuses with `409 CONFIRM_DEADLINE_PASSED` once `confirm_by` has passed (`datamodel.md`: no approval after the deadline).
1. Locks the booking and the helper, then re-runs availability for `helper_id` (`404` if not an active helper, `409` if no longer free).
2. Sets `approval_status = quoted`, `quote_amount`, `overrun_rate` (the service's hourly rate; the optional body field `overrun_rate` is only for a service without one), `quoted_by`, `pay_by` (48h, capped at `confirm_by`), `helper_id`, `helper_source = admin`.

**`POST .../deny`** body:
```json
{ "denial_reason": "No helper available in that area" }
```
Sets `approval_status = denied`, `denial_reason`, `helper_id = null`.

### 7.3 Helper management ✅

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/admin/bookings/:id/change-helper` | Reassign helper on any open booking |

Refused with `409 JOB_ENDED` when the job is completed, or still scheduled after `ends_at`.

Refused with `409 HOLD_ENDED` on an unpaid path B booking past `pay_by` (also for the alert change-helper).

Body: `{ "helper_id": "..." }`. Re-checks availability in the transaction, swaps `helper_id`, sets `helper_source = admin`, releases the old helper.

### 7.4 Alerts (job running over) ✅

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/admin/alerts/:id/change-helper` | Reassign the *next* appointment, resolve alert |
| `POST` | `/admin/alerts/:id/cancel-appointment` | Cancel next appointment, resolve alert |
| `POST` | `/admin/alerts/:id/dismiss` | Resolve as dismissed |

- `change-helper` body: `{ "helper_id": "..." }` → reassign `next_booking_id`, set `resolution = new_helper`.
- `cancel-appointment` body: `{ "cancellation_reason": "..." }` → cancel `next_booking_id` (must still be open), `resolution = cancelled`.
- `change-helper` / `cancel-appointment` only work on open `next_at_risk` alerts (`409 NO_NEXT_APPOINTMENT` otherwise).
- `dismiss` → `resolution = dismissed`.

### 7.5 Extra bills ✅

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/admin/extra-bills` | Bookings with `overrun_status = due` |
| `POST` | `/admin/bookings/:id/waive-extra-bill` | Set `overrun_status = waived` |

### 7.6 Admin cancellation ✅

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/admin/bookings/:id/cancel` | Cancel because previous job ran over |

Body: `{ "cancellation_reason": "..." }`. Sets `approval_status = cancelled`, `cancelled_at`, `cancelled_by = admin`, `cancellation_reason`, `helper_id = null`.

---

### 7.7 Booking deadlines ✅

`apps/api/src/expiry-job.ts` runs inside the API process: once at startup, then every minute.

| Deadline | Applies to | Effect |
|---|---|---|
| `confirm_by` | unpaid `awaiting_payment`, `pending_approval`, `quoted`, `accepted` | `expired`, helper released |
| `pay_by` | unpaid path B `quoted`, `accepted` with a helper | helper released, status unchanged |

---

## 8. Key flows

### Approve a request (path B)
1. Admin opens a `pending_approval` booking → `GET /bookings/:id`.
2. Admin requests helpers → `GET /bookings/:id/available-helpers` (built on `findAvailableHelpers`).
3. Admin submits quote + helper → `POST /bookings/:id/approve`.
4. Server locks the booking and helper, re-checks the helper is still free, then updates `bookings` in the same transaction.
5. Customer gets the quote (their flow, out of scope).

### Job runs over → resolve alert
1. Helper reports running over (or the 10-minute check detects it) → backend creates `admin_alerts`.
2. Admin sees the bell/alert → `GET /admin/alerts`.
3. Admin picks an action:
   - **Change helper** → `POST /alerts/:id/change-helper` (reassign next appointment).
   - **Cancel appointment** → `POST /alerts/:id/cancel-appointment`.
   - **Dismiss** → `POST /alerts/:id/dismiss`.

### Change helper on an open booking
1. Admin opens booking → `GET /bookings/:id/available-helpers`.
2. Admin picks a helper → `POST /bookings/:id/change-helper`.
3. Server re-checks in the transaction, swaps helper, releases the old one.

---

## 9. Cross-cutting rules

1. **Re-check availability inside the transaction** on every assignment (approve, change-helper, alert change).
2. **Never approve without a helper** — approval is refused if `helper_id` is missing.
3. **Every status change** goes through the guarded transition (data model rule 10).
4. **Idempotency** — refuse an action if the booking/alert is already in a terminal state (`denied`, `expired`, `cancelled`, `resolved`).
5. **Only open bookings** block a helper (`awaiting_payment`, `pending_approval`, `quoted`, `accepted`, `confirmed`).
6. Assignment must pass `checkSchedule` (R2–R5); the admin sees the same candidate set and may pick any of them.

---

## 10. Remaining work

The admin API (§6, §7) is complete. Still to build, outside the admin API:

1. **Overrun detection** — helper app "running over" update + the 10-minute check that sets `overrun_*` on `bookings` and creates `admin_alerts` (R7). Admin endpoints only read/resolve these.
2. **Customer payment assignment (path A)** — the payment step must assign a helper with the same `lockActiveHelper` + `checkHelperAvailability` pattern (R8) once payment is built.
3. **Frontend admin UI** — no consumer yet; it should use the response shapes in §7.

---

## 11. Known inconsistencies to resolve

- **`blocked_until`** still exists in `bookings` (`packages/db/src/schema/bookings.ts`) and is still written on booking creation, but `slot_check.md` §1 says to remove it and derive breaks from tasks. The availability code already ignores it; the schema migration is still pending.
- **Helper ordering**: `findAvailableHelpers` sorts by `users.id`, not "fewest hours that week" (the earlier draft's ordering). Confirm whether fewest-hours ordering is still required.
- **Customer routes' error shape**: `bookings.ts` and the global `onError` still return `{ error: "..." }`. Only admin routes use `{ error: { code, message } }`.
- **Response key casing**: the dashboard's top-level keys are snake_case (per §7.1) but row fields and other admin responses are camelCase (`bookingId`, `serviceType`, …), matching the customer API.

---

## 12. Open questions (from datamodel.md §9)

- Two customers paying for the last free helper simultaneously (race on payment) — may need a short hold.
- Whether path B needs more notice (72h) than path A.
- Whether cancelled paid bookings need refunds.
- Whether a `booking_history` table is required for the audit trail.

---

## 13. Next steps

See §10.
