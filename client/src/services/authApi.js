import { apiRequest } from "./api";

export function register(payload) {
  return apiRequest("/api/auth/register", { method: "POST", body: payload });
}

export function login(payload) {
  return apiRequest("/api/auth/login", { method: "POST", body: payload });
}

export function demoLogin(persona) {
  return apiRequest("/api/auth/demo", { method: "POST", body: { persona } });
}

export function getGoogleConfig() {
  return apiRequest("/api/auth/google/config");
}

export function googleLogin(idToken) {
  return apiRequest("/api/auth/google", {
    method: "POST",
    body: { idToken }
  });
}

export function linkGoogle(idToken, token) {
  return apiRequest("/api/auth/google/link", {
    method: "POST",
    token,
    body: { idToken }
  });
}

export function getMe(token) {
  return apiRequest("/api/auth/me", { token });
}

export function getHealth() {
  return apiRequest("/api/health");
}
