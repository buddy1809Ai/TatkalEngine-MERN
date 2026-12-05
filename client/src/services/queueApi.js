import { apiRequest } from "./api";

export function joinQueue(slug, token) {
  return apiRequest(`/api/queue/${encodeURIComponent(slug)}/join`, {
    method: "POST",
    token
  });
}

export function getQueueStatus(slug, token) {
  return apiRequest(`/api/queue/${encodeURIComponent(slug)}/status`, {
    token
  });
}

export function leaveQueue(slug, token) {
  return apiRequest(`/api/queue/${encodeURIComponent(slug)}/leave`, {
    method: "DELETE",
    token
  });
}
