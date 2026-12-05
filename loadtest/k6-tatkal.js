/**
 * TatkalEngine k6 Concurrency & Flash-Rush Load Test
 *
 * Targets ONLY a local/self-hosted TatkalEngine backend using a dedicated disposable InventoryUnit.
 * NEVER point BASE_URL at external or real booking websites.
 *
 * Setup steps (PowerShell):
 *   1. Start backend & seed data (`npm run seed` + `npm run dev:server`)
 *   2. Sign in as demo user & provision ONE disposable lab unit:
 *        $auth = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:5000/api/auth/demo" -ContentType "application/json" -Body '{"persona":"Aman"}'
 *        $unit = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:5000/api/lab/disposable-unit" -Headers @{ Authorization = "Bearer $($auth.token)" } -ContentType "application/json" -Body '{"dropSlug":"12289-csmt-nagpur-duronto"}'
 *   3. Run k6 against that disposable UNIT_ID:
 *        k6 run -e BASE_URL=http://127.0.0.1:5000 -e JWT_TOKEN=$auth.token -e DROP_SLUG=$unit.dropSlug -e UNIT_ID=$unit.unitId loadtest/k6-tatkal.js
 *   4. Reset disposable lab unit afterwards:
 *        Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:5000/api/lab/reset" -Headers @{ Authorization = "Bearer $($auth.token)" } -ContentType "application/json" -Body "{`"confirm`":true,`"labRunId`":`"$($unit.labRunId)`"}"
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:5000";
const JWT_TOKEN = __ENV.JWT_TOKEN || "";
const DROP_SLUG = __ENV.DROP_SLUG || "12289-csmt-nagpur-duronto";
const UNIT_ID = __ENV.UNIT_ID || "";

const vusCap = Math.min(50, Math.max(1, Number(__ENV.VUS || 20)));
const runDuration = __ENV.DURATION || "15s";

export const options = {
  vus: vusCap,
  duration: runDuration,
  thresholds: {
    http_req_duration: ["p(95)<500"],
    unexpected_errors: ["count==0"]
  }
};

const successfulHolds = new Counter("successful_holds");
const expectedConflicts = new Counter("expected_conflicts");
const rateLimited = new Counter("rate_limited");
const unexpectedErrors = new Counter("unexpected_errors");

export default function () {
  if (!JWT_TOKEN || !UNIT_ID) {
    throw new Error("Both JWT_TOKEN and disposable UNIT_ID env vars must be supplied to run k6-tatkal.js.");
  }

  const payload = JSON.stringify({
    dropSlug: DROP_SLUG,
    unitIds: [UNIT_ID],
    passengers: [
      {
        name: `k6 Contender VU${__VU}-${__ITER}`,
        age: 22,
        preference: "NA"
      }
    ]
  });

  const res = http.post(`${BASE_URL}/api/bookings/hold`, payload, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${JWT_TOKEN}`
    },
    tags: { name: "HoldDisposableUnit" }
  });

  const ok = check(res, {
    "status is expected (201, 409, or 429)": (r) => r.status === 201 || r.status === 409 || r.status === 429
  });

  if (res.status === 201) {
    successfulHolds.add(1);
  } else if (res.status === 409) {
    expectedConflicts.add(1);
  } else if (res.status === 429) {
    rateLimited.add(1);
  } else if (!ok) {
    unexpectedErrors.add(1);
  }

  sleep(0.1);
}
