# Admin API: Reference, Flows and Changes

How the admin API works, what each endpoint does, and what changed in the latest round of work.

Related documents: [`datamodel.md`](./datamodel.md) (booking design), [`slot_check.md`](./slot_check.md) (helper scheduling rules), [`admin-api-plan.md`](./admin-api-plan.md) (build plan and remaining work).

## Contents

1. [Basics](#1-basics)
2. [Key terms](#2-key-terms)
3. [Endpoint summary](#3-endpoint-summary)
4. [Shared flows](#4-shared-flows)
5. [Read endpoints](#5-read-endpoints)
6. [Action endpoints](#6-action-endpoints)
7. [Booking deadlines](#7-booking-deadlines)
8. [Full example](#8-full-example)
9. [Error codes](#9-error-codes)
10. [What changed](#10-what-changed)
11. [Testing](#11-testing)
12. [Known gaps](#12-known-gaps)

---

## 1. Basics

| Item | Value |
|---|---|
| Base path | `/admin` (no `/api` prefix) |
| Local URL | `http://localhost:8081/admin` (default port) |
| Auth header | `Authorization: Bearer <jwt>` |
| Token | HS256, signed with `JWT_SECRET`; `sub` is the user's ID |
| Body format | JSON |
| Money | Whole numbers in **minor units** (paise for INR). `150000` = ₹1,500 |
| Times | UTC in the database and responses |

Error responses from admin routes have this shape:

```json
{ "error": { "code": "HELPER_NOT_AVAILABLE", "message": "That helper is not available for this booking" } }
```

### Main files

| File | What it does |
|---|---|
| `apps/api/src/routes/admin.ts` | All admin endpoints |
| `apps/api/src/routes/admin.schemas.ts` | Request body rules (zod) |
| `apps/api/src/auth.ts` | Token and admin role checks |
| `apps/api/src/helper-availability.ts` | Helper availability and helper lock |
| `apps/api/src/expiry-job.ts` | Automatic booking deadlines |
| `apps/api/src/index.ts` | Starts the server and the deadline job |

---

## 2. Key terms

**Approval modes**

| `approval_mode` | Meaning |
|---|---|
| `auto` (path A) | The system sets the price. No admin approval. |
| `admin` (path B) | An admin sets the price and picks a helper. |

**Booking statuses**

| Status | Meaning | Open? |
|---|---|---|
| `awaiting_payment` | Path A, not paid yet | Yes |
| `pending_approval` | Path B, waiting for the admin | Yes |
| `quoted` | Admin has sent a quote | Yes |
| `accepted` | Customer accepted the quote | Yes |
| `confirmed` | Paid and confirmed | Yes |
| `denied` | Admin refused the request | No |
| `declined` | Customer refused the quote | No |
| `expired` | Not confirmed in time | No |
| `cancelled` | Cancelled | No |

An open booking with a helper takes up that helper's time.

```
Path A:  awaiting_payment ──pay──▶ confirmed

Path B:  pending_approval ──approve──▶ quoted ──accept──▶ accepted ──pay──▶ confirmed
                 │
                 └──deny──▶ denied

Deadline:  unpaid open booking ──confirm_by passes──▶ expired
Cancel:    any open booking ──cancel──▶ cancelled
```

The accept and pay steps come from the design. They aren't part of the admin API, and payment isn't built yet.

**Alert kinds**

| Kind | Meaning |
|---|---|
| `next_at_risk` | A helper's next appointment is at risk |
| `running_over` | A job is taking longer than planned |
| `break_due` | A helper needs a break |

---

## 3. Endpoint summary

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/admin/dashboard` | Dashboard sections and open alert count |
| `GET` | `/admin/alerts` | Open alerts |
| `GET` | `/admin/extra-bills` | Unpaid extra bills |
| `GET` | `/admin/bookings/:id` | Booking details |
| `GET` | `/admin/bookings/:id/available-helpers` | Helpers free for a booking |
| `GET` | `/admin/bookings/:id/alerts` | Resolved alerts for a booking |
| `POST` | `/admin/bookings/:id/approve` | Approve with a quote and helper |
| `POST` | `/admin/bookings/:id/deny` | Deny a request |
| `POST` | `/admin/bookings/:id/change-helper` | Change a booking's helper |
| `POST` | `/admin/bookings/:id/cancel` | Cancel a booking |
| `POST` | `/admin/bookings/:id/waive-extra-bill` | Waive an extra bill |
| `POST` | `/admin/alerts/:id/change-helper` | Change the next appointment's helper |
| `POST` | `/admin/alerts/:id/cancel-appointment` | Cancel the next appointment |
| `POST` | `/admin/alerts/:id/dismiss` | Dismiss an alert |

---

## 4. Shared flows

### 4.1 Sign-in check (every admin request)

```
Request
  ↓
Valid token?
  ├─ No  → 401 UNAUTHENTICATED
  └─ Yes
      ↓
    User is an admin and not deactivated?
      ├─ No  → 403 FORBIDDEN
      └─ Yes → save adminId, run the route
```

The role is read from the database on each request, so a role change applies immediately. The saved `adminId` is recorded when an admin approves, cancels or resolves an alert.

If an admin route fails unexpectedly, the error is logged and the response is `500 INTERNAL`.

### 4.2 Body validation

| Body used by | Field | Rule |
|---|---|---|
| Approve | `quote_amount` | Whole number above 0 |
| Approve | `currency` | Exactly 3 characters |
| Approve, change helper | `helper_id` | Non-empty text |
| Approve | `overrun_rate` | Optional whole number above 0 (see [6.1](#61-approve-post-adminbookingsidapprove)) |
| Deny | `denial_reason` | Non-empty after trimming spaces |
| Cancel, cancel appointment | `cancellation_reason` | Non-empty after trimming spaces |

A bad or missing body returns `400 VALIDATION`. When one field is wrong, the message starts with its name, for example `currency: …`.

### 4.3 Transactions and locks

Every action that changes data runs in a **transaction**: its changes are saved together. Each route returns its errors before it changes anything.

The booking or alert is read with a **lock** (`FOR UPDATE`). A second request that wants the same row waits for the first to finish, then sees the new data.

### 4.4 Claiming a helper

Used by approve and both change-helper routes.

```
Lock the helper's user row
  ↓
Is it an active employee?
  ├─ No  → 404 HELPER_NOT_FOUND
  └─ Yes
      ↓
    Check the helper's schedule
      ├─ A rule is broken → 409 HELPER_NOT_AVAILABLE
      └─ Free             → continue and save
```

**Why lock the helper?** Two admins could assign the same helper to two **different** bookings at once. The booking locks wouldn't stop this.

| Step | Without a helper lock | With a helper lock |
|---|---|---|
| 1 | A checks Helper One: free | A locks Helper One and checks: free |
| 2 | B checks Helper One: free | B tries to lock Helper One and **waits** |
| 3 | A saves | A saves and releases the lock |
| 4 | B saves: **double-booked** | B checks again, sees A's booking, and is refused if they clash |

This protection covers the admin routes that use this step. It hasn't been tested with simultaneous requests.

**Scheduling rules** (details in `slot_check.md`):

| Rule | Limit |
|---|---|
| R2 | At least 1 hour between two tasks |
| R3 | At most 9 hours of work in any 24 hours |
| R4 | At most 12 hours from a shift's first start to its last end; a gap of 8 hours ends a shift |
| R5 | At most 40 hours of work in any 7 days, with a 24-hour break in every 7 days |

---

## 5. Read endpoints

These don't change data.

### `GET /admin/dashboard`

```json
{
  "approved": [],
  "to_be_approved": [],
  "awaiting_customer": [],
  "cancelled": [],
  "extra_bills": [],
  "open_alert_count": 3
}
```

| Section | Contains |
|---|---|
| `approved` | `confirmed` bookings |
| `to_be_approved` | `pending_approval` bookings |
| `awaiting_customer` | `awaiting_payment`, `quoted` and `accepted` bookings |
| `cancelled` | `cancelled` bookings |
| `extra_bills` | Bookings with `overrun_status = due` |

A booking can appear twice, for example in `approved` and `extra_bills`. Each row has: `bookingId`, `serviceType`, `dateTime`, `destination`, `approvalStatus`, `jobStatus`, `overrunStatus`, `quoteAmount`, `currency`, `customerName`, `customerPhone`, `helperName`.

The section names and `open_alert_count` use snake_case. Fields inside rows use camelCase.

### `GET /admin/alerts`

Returns `{ "alerts": [...] }` with unresolved alerts. `next_at_risk` alerts come first, and newer alerts come first within each group. Each has `alertId`, `kind`, `message`, `createdAt` and `booking`. `nextBooking` is filled in for `next_at_risk` and is `null` otherwise.

### `GET /admin/extra-bills`

Returns `{ "extraBills": [...] }`: bookings with a `due` extra bill, latest booking date first.

### `GET /admin/bookings/:id`

Returns `booking`, `customer` and `helper`. `booking` includes both deadlines: `confirmBy` (the last time it can be approved or paid) and `payBy` (`null` until there's a payment window). `helper` is `null` when none is assigned. Unknown ID: `404 BOOKING_NOT_FOUND`.

### `GET /admin/bookings/:id/available-helpers`

Returns `{ "helpers": [{ "id": "...", "name": "..." }] }`: active helpers whose schedule allows this booking, ordered by ID. The list doesn't reserve anyone. Assignment checks again.

### `GET /admin/bookings/:id/alerts`

Returns `{ "alerts": [...] }`: **resolved** alerts for the booking, most recently resolved first, with who resolved each one and how.

---

## 6. Action endpoints

All of these also go through the [sign-in check](#41-sign-in-check-every-admin-request).

### 6.1 Approve: `POST /admin/bookings/:id/approve`

```json
{ "quote_amount": 150000, "currency": "INR", "helper_id": "44444444-4444-4444-8444-444444444444" }
```

```
Validate the body                         → 400 VALIDATION
Lock the booking; does it exist?          → 404 BOOKING_NOT_FOUND
Is it pending_approval?                   → 409 INVALID_STATUS
Is confirm_by still in the future?        → 409 CONFIRM_DEADLINE_PASSED
Work out the extra-time rate              → 400 OVERRUN_RATE_FIXED / OVERRUN_RATE_REQUIRED
Claim the helper                          → 404 HELPER_NOT_FOUND / 409 HELPER_NOT_AVAILABLE
Save
```

Saves: status `quoted`, the quote and currency, `overrun_rate`, `quoted_by`, the helper (`helper_source = admin`), and `pay_by`.

**Extra-time rate** (`overrun_rate`, per hour, in paise). It's the service's hourly rate for the booking's currency, the same one path A uses: the waiting rate for a driver, the service rate for a companion.

| Service has an hourly rate? | `overrun_rate` in the body | Result |
|---|---|---|
| Yes | Left out, or equal to the rate | The service's rate is saved |
| Yes | A different number | `400 OVERRUN_RATE_FIXED` |
| No | A number | That number is saved |
| No | Left out | `400 OVERRUN_RATE_REQUIRED` |

This change doesn't update bookings that were approved earlier.

`pay_by` is **48 hours from now or `confirm_by`, whichever comes first**.

| Job start | Approved | 48 hours later | `confirm_by` | `pay_by` |
|---|---|---|---|---|
| 10 Dec, 10 AM | 3 Dec, 2 PM | 5 Dec, 2 PM | 8 Dec, 10 AM | **5 Dec, 2 PM** |
| 6 Dec, 10 AM | 3 Dec, 2 PM | 5 Dec, 2 PM | 4 Dec, 10 AM | **4 Dec, 10 AM** |

Response: `{ "booking": { bookingId, approvalStatus, quoteAmount, currency, overrunRate, helperId, payBy } }`

### 6.2 Deny: `POST /admin/bookings/:id/deny`

```json
{ "denial_reason": "No helper available in that area" }
```

Only a `pending_approval` booking (`409 INVALID_STATUS` otherwise). Saves status `denied` and the reason, and clears the helper.

### 6.3 Change helper: `POST /admin/bookings/:id/change-helper`

```json
{ "helper_id": "55555555-5555-4555-8555-555555555555" }
```

```
Validate the body                              → 400 VALIDATION
Lock the booking; does it exist?               → 404 BOOKING_NOT_FOUND
Is it open?                                    → 409 INVALID_STATUS
Is the job already over? (see below)           → 409 JOB_ENDED
Has the helper hold ended? (see below)         → 409 HOLD_ENDED
Is this a different helper?                    → 409 SAME_HELPER
Claim the helper                               → 404 HELPER_NOT_FOUND / 409 HELPER_NOT_AVAILABLE
Save the new helper (helper_source = admin)
```

The **job is over** when it's `completed`, or it's still `scheduled` and `ends_at` has passed. A job marked `in_progress` or `running_over` can still be reassigned.

The **hold has ended** when the booking is path B, is `quoted` or `accepted`, and `pay_by` has passed. Without this check, the change would succeed and the deadline job would then remove the helper at its next check.

Response: `{ "booking": { bookingId, helperId, previousHelperId } }`

### 6.4 Cancel: `POST /admin/bookings/:id/cancel`

```json
{ "cancellation_reason": "Previous job ran over" }
```

Any open booking (`409 INVALID_STATUS` otherwise). Saves status `cancelled`, the time, the admin and the reason, and clears the helper.

### 6.5 Waive extra bill: `POST /admin/bookings/:id/waive-extra-bill`

No body. Only when `overrun_status = due` (`409 INVALID_STATUS` otherwise). Changes it to `waived`.

### 6.6 Alert actions

An alert ID that isn't a UUID returns `404 ALERT_NOT_FOUND` on all three actions.

**Change helper and cancel appointment** act on the **next** appointment named in the alert. Both first do this:

```
Lock the alert; is it open?               → 404 ALERT_NOT_FOUND
Is it next_at_risk with a next booking?   → 409 NO_NEXT_APPOINTMENT
Lock the next booking; is it open?        → 404 BOOKING_NOT_FOUND / 409 INVALID_STATUS
```

| Endpoint | Body | Then | Alert resolution |
|---|---|---|---|
| `POST /admin/alerts/:id/change-helper` | `helper_id` | Same job-over, hold, same-helper and claim checks as [6.3](#63-change-helper-post-adminbookingsidchange-helper), then saves the helper | `new_helper` |
| `POST /admin/alerts/:id/cancel-appointment` | `cancellation_reason` | Cancels the next booking and clears its helper | `cancelled` |
| `POST /admin/alerts/:id/dismiss` | None | Works on any open alert; changes no booking | `dismissed` |

The body is validated before these steps (`400 VALIDATION`). The booking change and the alert resolution are saved together.

---

## 7. Booking deadlines

### Two deadlines

| | `pay_by` | `confirm_by` |
|---|---|---|
| Question | How long is the helper reserved? | How late can the booking be paid? |
| Set | 48 hours after the quote (path A: after submitting), capped at `confirm_by` | 48 hours before the job |
| Effect when passed | Path B: helper released | Unpaid booking expires |
| Can the customer still pay? | Yes, if a helper is free | No |

### What the job does

`apps/api/src/expiry-job.ts` runs inside the API: once at startup, then every 60 seconds.

| Order | Applies to | Effect |
|---|---|---|
| 1. `confirm_by` passed | Unpaid `awaiting_payment`, `pending_approval`, `quoted`, `accepted` | Status `expired`, helper cleared |
| 2. `pay_by` passed | Unpaid path B `quoted` or `accepted` with a helper | Helper cleared, status unchanged |

- `confirm_by` runs first, so a booking past both deadlines expires straight away.
- Paid bookings and closed bookings aren't changed.
- Running it again makes no further change to bookings it has already handled.
- If a check fails, the error is logged and the next check tries again.
- Changes can happen up to about a minute after a deadline. If the API is off, they happen when it starts.

### Late approval

| Admin clicks Approve | Result |
|---|---|
| After `confirm_by`, before the job's next check | `409 CONFIRM_DEADLINE_PASSED` |
| After the job has expired the booking | `409 INVALID_STATUS` |

### Late payment (design only, not built)

After `pay_by` and before `confirm_by`, payment must check for a free helper **before taking money**. If one is free, assign them and take the payment. If none is free, take no money, mark the booking `expired` and ask the customer to send a new request.

---

## 8. Full example

Anu's job is on **10 December at 10:00 AM** and needs admin approval. Anu never pays. Times show when each deadline passes; the job applies it at its next check.

| When | Event | Status | Helper |
|---|---|---|---|
| Before 3 Dec | Anu sends the request | `pending_approval` | None |
| 3 Dec, 2 PM | Admin approves with ₹1,500 (`150000`) | `quoted` | Helper One |
| 4 Dec | Admin may change the helper | `quoted` | Helper One unless changed |
| 5 Dec, 2 PM | `pay_by` passes | `quoted` | Released |
| 6 Dec | Admin tries to change the helper: `HOLD_ENDED` | `quoted` | None |
| 8 Dec, 10 AM | `confirm_by` passes | `expired` | None |

### Example: a job running over

```
A next_at_risk alert exists
  ↓
GET /admin/alerts
  ↓
GET /admin/bookings/<next booking>/available-helpers
  ↓
Admin picks one:
  ├─ POST /admin/alerts/:id/change-helper        → new helper, alert resolved
  ├─ POST /admin/alerts/:id/cancel-appointment   → booking cancelled, alert resolved
  └─ POST /admin/alerts/:id/dismiss              → alert resolved, booking unchanged
```

Creating these alerts automatically isn't built yet. The local seed data includes sample alerts.

---

## 9. Error codes

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION` | Bad or missing body |
| 400 | `OVERRUN_RATE_REQUIRED` | Service has no hourly rate and none was entered |
| 400 | `OVERRUN_RATE_FIXED` | A rate different from the service's was entered |
| 401 | `UNAUTHENTICATED` | Missing or invalid token |
| 403 | `FORBIDDEN` | Not an active admin |
| 404 | `BOOKING_NOT_FOUND` | No such booking |
| 404 | `ALERT_NOT_FOUND` | No open alert with that ID |
| 404 | `HELPER_NOT_FOUND` | Not an active employee |
| 409 | `INVALID_STATUS` | Action not allowed in the current status |
| 409 | `CONFIRM_DEADLINE_PASSED` | Approving after `confirm_by` |
| 409 | `HELPER_NOT_AVAILABLE` | Breaks a scheduling rule |
| 409 | `JOB_ENDED` | Changing the helper of a finished job |
| 409 | `SAME_HELPER` | Helper is already assigned |
| 409 | `HOLD_ENDED` | Changing the helper after the hold ended |
| 409 | `NO_NEXT_APPOINTMENT` | Alert has no next appointment |
| 500 | `INTERNAL` | Unexpected error |

---

## 10. What changed

The endpoints, sign-in middleware, body schemas and most booking locks already existed when this round of work began.

| Change | Problem before | Now | File |
|---|---|---|---|
| Type errors fixed | Typecheck failed in waive and approve | Typecheck passes | `admin.ts` |
| Helper lock | Two different bookings could get the same helper at once | Assignments to one helper take turns | `helper-availability.ts`, `admin.ts` |
| Helper validation | Assignment didn't check that the ID was an active employee | `404 HELPER_NOT_FOUND` | `admin.ts` |
| Alert lock | Alert change-helper and cancel read the alert without a lock | Alert is locked | `admin.ts` |
| Cancel appointment check | Could cancel a booking that was no longer open | Locks it and checks its status | `admin.ts` |
| Deactivated admins | The role check didn't check deactivation | Refused with `403` | `auth.ts` |
| Single token check | Token was checked twice per request | Checked once | `admin.ts`, `auth.ts` |
| Admin error handler | Unexpected errors used a different shape | `500 INTERNAL` in the admin shape | `admin.ts` |
| Validation messages | Didn't name the field | Field name included | `admin.ts` |
| Late approval | Could approve after `confirm_by` | `409 CONFIRM_DEADLINE_PASSED` | `admin.ts` |
| Deadline job | No job applied the deadlines | Releases helpers and expires bookings | `expiry-job.ts`, `index.ts` |
| Change after hold ended | With the new job, a new assignment would be removed again | `409 HOLD_ENDED` | `admin.ts` |
| Extra-time rate | Approve didn't set it, leaving `0` | Copied from the service, or entered when the service has none | `admin.ts`, `admin.schemas.ts`, `pricing.ts` (export only) |
| Dashboard | Bookings waiting on the customer had no section | New `awaiting_customer` section | `admin.ts` |
| Finished jobs | Their helper could be changed | `409 JOB_ENDED` | `admin.ts` |
| Bad alert IDs | Not validated before the database query | `404 ALERT_NOT_FOUND` | `admin.ts` |
| Build plan | Out of date | Updated | `admin-api-plan.md` |

No database schema changes were made for these.

**More decisions to confirm** (I didn't find these in the design): the `awaiting_customer` section, and treating a `scheduled` job whose time has passed as over.

**Rate difference to confirm:** `datamodel.md` gives a driver's extra-time rate as ₹100 an hour. The pricing code uses the driver's waiting rate, which is ₹20 an hour in the local database. Approve follows the code, so both paths charge the same.

**Decision to confirm:** `datamodel.md` doesn't say what happens when an admin changes the helper after `pay_by`. Refusing it (`HOLD_ENDED`) is an exception to "change the helper on any open booking". The alternative is to give the booking a new `pay_by`.

---

## 11. Testing

### Setup

1. Start the database and API from `lemmido_backend/`:

   ```powershell
   docker compose up -d
   pnpm --filter api dev
   ```

2. In a second PowerShell window, from `lemmido_backend\apps\api`, create an admin token (valid for 2 hours) and a helper function. This uses the seeded admin's ID, for local testing.

   ```powershell
   $token = node --env-file=../../.env --input-type=module -e "import {SignJWT} from 'jose'; console.log(await new SignJWT({}).setProtectedHeader({alg:'HS256'}).setSubject('33333333-3333-4333-8333-333333333333').setExpirationTime('2h').sign(new TextEncoder().encode(process.env.JWT_SECRET)))"

   function Invoke-AdminApi($Method, $Path, $Body) {
     $request = @{ Method = $Method; Uri = "http://localhost:8081/admin$Path"; Headers = @{ Authorization = "Bearer $token" } }
     if ($Body) { $request.Body = $Body | ConvertTo-Json; $request.ContentType = "application/json" }
     try { Invoke-RestMethod @request | ConvertTo-Json -Depth 6 }
     catch { "$($_.Exception.Message)"; $_.ErrorDetails.Message }
   }
   ```

3. Call endpoints:

   ```powershell
   Invoke-AdminApi GET /dashboard
   Invoke-AdminApi POST /bookings/bk_pending/approve @{ quote_amount = 150000; currency = "INR"; helper_id = "44444444-4444-4444-8444-444444444444" }
   ```

`POST` calls change your local data. The seed script skips rows that already exist, so running it again doesn't restore changed rows. Its dates are fixed: `bk_pending` has `confirm_by` **30 November 2026, 3:30 PM India time**. After that, the running API expires it if it's unpaid, and testing approval needs newer seed dates.

The seeded `bk_next` is `scheduled` and ended on 28 November 2026, 8:00 PM India time, so changing its helper (directly or from its alert) now returns `JOB_ENDED`. Testing a successful change to it needs newer seed dates.

### Results so far

| What was tested | Result |
|---|---|
| Typecheck, after the latest code change | Passed |
| Schema check (`drizzle generate`), run before the deadline changes | No schema changes |
| Smoke test, 16 checks, run before the deadline changes: sign-in, reads, refused requests | Passed |
| Late approval | `CONFIRM_DEADLINE_PASSED`, booking unchanged |
| Deadline rules, 11 booking cases in a rolled-back transaction | All correct |
| Second job run | No further changes |
| Job run at API startup | Released a temporary booking's helper |
| Change helper after the hold ended (booking route) | `HOLD_ENDED` |
| Rate, dashboard, finished-job and alert ID changes: 14 API checks with temporary data, including successful approve and booking change-helper | Passed; existing bookings and alerts unchanged |
| Shared package tests | 74 passed |

**Not tested:**

- Successful deny, cancel, waive and alert actions
- `HELPER_NOT_AVAILABLE`
- `HOLD_ENDED` through the alert route
- Two requests at the same time
- A later, timed run of the job (only direct runs and the startup run)

---

## 12. Known gaps

### In the admin API

This comes from reading the code. It hasn't been reproduced.

| Gap | Effect |
|---|---|
| Cancel and deny don't resolve related alerts | An alert can stay open for a cancelled booking. (Cancel appointment resolves only the alert it was called on.) |
| Dashboard has no section for `denied`, `declined` or `expired` | These appear only in `extra_bills`, if they have a bill due. The design lists no admin section for them. |

### Not built yet

- **Overrun detection:** marking jobs as running over and creating admin alerts.
- **Payment:** including helper checks and assignment, using the same helper lock.
- **Admin screens:** the frontend that uses this API. It must convert rupees to paise.
