import { apiRequest } from "./api";

export function listDrops({ category = "", search = "" } = {}) {
  const params = new URLSearchParams();
  if (category && category !== "ALL") params.set("category", category);
  if (search && search.trim()) params.set("search", search.trim());
  const qs = params.toString();
  return apiRequest(`/api/drops${qs ? `?${qs}` : ""}`);
}

export function getDropBySlug(slug, token = null) {
  return apiRequest(`/api/drops/${encodeURIComponent(slug)}`, { token });
}

export function getDropUnits(slug, { section = "", page = 1, limit = 100 } = {}) {
  const params = new URLSearchParams();
  if (section) params.set("section", section);
  params.set("page", String(page));
  params.set("limit", String(limit));
  return apiRequest(`/api/drops/${encodeURIComponent(slug)}/units?${params.toString()}`);
}
