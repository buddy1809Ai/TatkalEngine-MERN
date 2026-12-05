const rawApiUrl = String(import.meta.env.VITE_API_URL || "").trim();
const API_BASE = (rawApiUrl || (import.meta.env.DEV ? "http://localhost:5000" : "")).replace(/\/+$/, "");
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === "function" ? fn : null;
}

export function getApiBaseUrl() {
  return API_BASE;
}

export async function apiRequest(
  path,
  {
    method = "GET",
    token = null,
    body = null,
    headers = {},
    signal = undefined,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
  } = {}
) {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timeoutHandle =
    Number(timeoutMs) > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, Number(timeoutMs))
      : null;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (err) {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (signal) signal.removeEventListener("abort", onExternalAbort);

    if (timedOut) {
      const timeoutErr = new Error(
        "Request timed out. The server may be waking up or busy — please retry."
      );
      timeoutErr.status = 408;
      timeoutErr.code = "REQUEST_TIMEOUT";
      throw timeoutErr;
    }

    if (err?.name === "AbortError") {
      throw err;
    }

    const netErr = new Error(
      "Unable to reach TatkalEngine server. Please check your connection and try again."
    );
    netErr.status = 0;
    netErr.code = "NETWORK_ERROR";
    throw netErr;
  }

  if (timeoutHandle) clearTimeout(timeoutHandle);
  if (signal) signal.removeEventListener("abort", onExternalAbort);

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 && unauthorizedHandler && token) {
      unauthorizedHandler(data?.message || "Session expired. Please sign in again.");
    }
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.code || "API_ERROR";
    err.data = data;
    throw err;
  }

  return data;
}
