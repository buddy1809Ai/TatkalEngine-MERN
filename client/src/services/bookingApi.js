import { apiRequest } from "./api";

export function holdInventory({ dropSlug, unitIds, passengers }, token) {
  return apiRequest("/api/bookings/hold", {
    method: "POST",
    token,
    body: { dropSlug, unitIds, passengers }
  });
}

export function confirmBooking(
  { holdToken, paymentMethod, simulateFailure = false },
  { token, idempotencyKey }
) {
  return apiRequest("/api/bookings/confirm", {
    method: "POST",
    token,
    headers: {
      "Idempotency-Key": idempotencyKey
    },
    body: { holdToken, paymentMethod, simulateFailure }
  });
}

export function getMyBookings(token) {
  return apiRequest("/api/bookings/my", { token });
}

export function getBookingByPnr(pnr, token = null) {
  return apiRequest(`/api/bookings/pnr/${encodeURIComponent(pnr)}`, { token });
}

export function cancelBooking(bookingId, token) {
  return apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: "POST",
    token
  });
}

export function joinWaitlist({ dropSlug, sectionCode, passengers }, token) {
  return apiRequest("/api/bookings/waitlist", {
    method: "POST",
    token,
    body: { dropSlug, sectionCode, passengers }
  });
}
