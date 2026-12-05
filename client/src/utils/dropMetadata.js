export function pluralizeUnit(unitLabel = "Berth", count = 0) {
  const lower = String(unitLabel || "berth").trim().toLowerCase();
  if (count === 1) return lower;
  if (lower.endsWith("s")) return `${lower}es`;
  return `${lower}s`;
}

export function getDefaultJourneyDate() {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const day = String(tomorrow.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayIsoDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatReadableDate(isoDate) {
  if (!isoDate) return "";
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

/**
 * Extracts structured railway schedule & fare metadata from backend DropEvent records
 * without inventing live IRCTC availability.
 */
export function parseDropMetadata(drop) {
  const title = String(drop?.title || "");
  const route = String(drop?.routeOrVenue || "");
  const scheduleText = String(drop?.scheduleText || "");
  const subtitle = String(drop?.subtitle || "");

  // Extract 4–5 digit train number prefix (e.g., "12289")
  const numMatch = title.match(/^(\d{4,5})\s+(.+)$/);
  const codeBadge = numMatch ? numMatch[1] : "TRAIN";
  const displayName = numMatch ? numMatch[2] : title;

  // Parse origin & destination from "Origin to Destination"
  const toSplit = route.split(/\s+to\s+/i);
  const origin = toSplit.length >= 2 ? toSplit[0].trim() : route;
  const destination = toSplit.length >= 2 ? toSplit.slice(1).join(" to ").trim() : null;

  // Extract explicit departure, arrival, and duration strings from scheduleText
  const depMatch = scheduleText.match(/Departs?\s+(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)/i);
  const fallbackTimeMatch = scheduleText.match(/\b(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i);
  const arrMatch = scheduleText.match(/Arrives?\s+(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)/i);
  const durMatch = scheduleText.match(/Duration\s+([^•]+)/i);

  const departureRaw = depMatch?.[1] || (fallbackTimeMatch ? fallbackTimeMatch[0] : "");
  const arrivalDisplay = arrMatch?.[1]?.trim() || null;
  const durationDisplay = durMatch?.[1]?.trim() || null;

  let departureDisplay = departureRaw || null;
  let departureMinutes = 24 * 60;
  let timeSlot = "ALL";

  const timeParts = departureRaw.match(/(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i);
  if (timeParts) {
    let hour = Number(timeParts[1]);
    const mins = Number(timeParts[2]);
    const meridiem = timeParts[3] ? timeParts[3].toUpperCase() : "";
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;

    departureMinutes = hour * 60 + mins;
    departureDisplay = timeParts[3]
      ? `${timeParts[1]}:${timeParts[2]} ${meridiem}`
      : `${String(hour).padStart(2, "0")}:${timeParts[2]}`;

    if (hour < 6) timeSlot = "EARLY_MORNING";
    else if (hour < 12) timeSlot = "MORNING";
    else if (hour < 18) timeSlot = "AFTERNOON";
    else timeSlot = "EVENING";
  }

  const combined = `${title} ${subtitle} ${scheduleText}`.toLowerCase();
  let trainType = "EXPRESS";
  let trainTypeLabel = "Express";

  if (combined.includes("superfast") || combined.includes("rajdhani") || combined.includes("shatabdi")) {
    trainType = "SUPERFAST";
    trainTypeLabel = combined.includes("rajdhani")
      ? "Rajdhani"
      : combined.includes("shatabdi")
      ? "Shatabdi"
      : "Superfast";
  } else if (combined.includes("duronto")) {
    trainType = "EXPRESS";
    trainTypeLabel = "Duronto";
  }

  const prices = (drop?.sections || []).map((s) => Number(s.priceInr || 0));
  const minFare = prices.length ? Math.min(...prices) : 0;
  const maxFare = prices.length ? Math.max(...prices) : 0;

  return {
    codeBadge,
    displayName,
    origin,
    destination,
    departureDisplay,
    arrivalDisplay,
    durationDisplay,
    departureMinutes,
    timeSlot,
    trainType,
    trainTypeLabel,
    minFare,
    maxFare
  };
}
