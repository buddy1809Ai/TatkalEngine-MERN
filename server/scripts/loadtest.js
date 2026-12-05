const http = require("node:http");
const https = require("node:https");
const crypto = require("node:crypto");
const { runHttpHoldStorm } = require("../services/concurrencyRunner");

function parseCliArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const [rawKey, rawVal] = arg.slice(2).split("=");
    if (rawKey && rawVal !== undefined) {
      out[rawKey] = rawVal;
    }
  }
  return out;
}

function requestJson(baseUrl, path, { method = "GET", token = null, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(path, baseUrl);
    const isHttps = target.protocol === "https:";
    const transport = isHttps ? https : http;
    const payload = body ? JSON.stringify(body) : null;

    const req = transport.request(
      {
        hostname: target.hostname,
        port: target.port || (isHttps ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = null;
          try {
            data = JSON.parse(text);
          } catch {
            data = null;
          }
          resolve({ status: res.statusCode, data });
        });
      }
    );

    req.setTimeout(15_000, () => req.destroy(new Error("HTTP request timed out")));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runCliLoadTest() {
  const cli = parseCliArgs(process.argv.slice(2));
  const baseUrl = cli["base-url"] || process.env.BASE_URL || "http://127.0.0.1:5000";
  const requestCount = Math.min(2000, Math.max(10, Number(cli.requests || process.env.LOADTEST_REQUESTS || 500)));
  const concurrency = Math.min(50, Math.max(1, Number(cli.concurrency || process.env.LOADTEST_CONCURRENCY || 50)));
  const dropSlug = cli.drop || process.env.LOADTEST_DROP_SLUG || "12289-csmt-nagpur-duronto";
  const contenderAccounts = Math.min(25, Math.max(2, Number(cli.contenders || process.env.LOADTEST_CONTENDERS || 20)));

  const demoAuth = await requestJson(baseUrl, "/api/auth/demo", {
    method: "POST",
    body: { persona: "Aman" }
  });

  if (demoAuth.status !== 200 || !demoAuth.data?.token) {
    throw new Error(`Demo authentication failed (status=${demoAuth.status}). Is server running & seeded?`);
  }

  const adminToken = demoAuth.data.token;
  const disposable = await requestJson(baseUrl, "/api/lab/disposable-unit", {
    method: "POST",
    token: adminToken,
    body: { dropSlug }
  });

  if (disposable.status !== 201 || !disposable.data?.unitId) {
    throw new Error(`Could not provision disposable unit (${disposable.status}): ${disposable.data?.message || ""}`);
  }

  const { unitId, labRunId } = disposable.data;
  const identities = [];

  try {
    const batchSuffix = crypto.randomBytes(3).toString("hex");
    for (let i = 0; i < contenderAccounts; i += 1) {
      const reg = await requestJson(baseUrl, "/api/auth/register", {
        method: "POST",
        body: {
          name: `LoadContender ${i + 1}`,
          email: `load-${batchSuffix}-${i + 1}@tatkalengine.local`,
          password: `LoadPass!${batchSuffix}`
        }
      });
      if (reg.status === 201 && reg.data?.token && reg.data?.user?.id) {
        identities.push({
          userId: reg.data.user.id,
          label: reg.data.user.name,
          token: reg.data.token
        });
      }
    }

    if (identities.length === 0) {
      identities.push({
        userId: demoAuth.data.user.id,
        label: demoAuth.data.user.name,
        token: adminToken
      });
    }

    const storm = await runHttpHoldStorm({
      baseUrl,
      dropSlug,
      unitId,
      requestCount,
      concurrency,
      identities,
      labRunId
    });

    const m = storm.metrics;
    console.log("TatkalEngine Load Test");
    console.log(`Target: ${dropSlug} (disposable unit ${disposable.data.unitCode})`);
    console.log(`Requests: ${m.totalRequests}`);
    console.log(`Concurrency: ${storm.concurrencyUsed}`);
    console.log(`Successes: ${m.successCount}`);
    console.log(`Conflicts: ${m.conflictCount}`);
    console.log(`429 Responses: ${m.rateLimitedCount}`);
    console.log(`Errors: ${m.errorCount}`);
    console.log(`P50: ${m.p50Ms ?? "N/A"} ms`);
    console.log(`P95: ${m.p95Ms ?? "N/A"} ms`);
    console.log(`P99: ${m.p99Ms ?? "N/A"} ms`);
    console.log(`RPS: ${m.requestsPerSecond}`);

    if (m.errorCount > 0) {
      process.exitCode = 1;
    }
  } finally {
    // Always clean up lab-owned disposable unit and lab telemetry
    await requestJson(baseUrl, "/api/lab/reset", {
      method: "POST",
      token: adminToken,
      body: { confirm: true, labRunId }
    }).catch(() => {});
  }
}

runCliLoadTest().catch((err) => {
  console.error("[TatkalEngine LoadTest] Failed:", err.message);
  process.exit(1);
});
