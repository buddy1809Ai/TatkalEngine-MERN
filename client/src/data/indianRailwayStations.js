/**
 * Representative illustrative Indian Railway station directory for TatkalEngine demo search.
 * Educational simulation only — not a complete official Indian Railways station list.
 */
export const INDIAN_RAILWAY_STATIONS = [
  { code: "NGP", name: "Nagpur", city: "Nagpur", state: "Maharashtra" },
  { code: "CSMT", name: "Mumbai CSMT", city: "Mumbai", state: "Maharashtra" },
  { code: "MMCT", name: "Mumbai Central", city: "Mumbai", state: "Maharashtra" },
  { code: "PUNE", name: "Pune Junction", city: "Pune", state: "Maharashtra" },
  { code: "NDLS", name: "New Delhi", city: "Delhi", state: "Delhi" },
  { code: "DLI", name: "Delhi Junction", city: "Delhi", state: "Delhi" },
  { code: "HWH", name: "Howrah Junction", city: "Howrah / Kolkata", state: "West Bengal" },
  { code: "MAS", name: "Chennai Central", city: "Chennai", state: "Tamil Nadu" },
  { code: "SBC", name: "Bengaluru City", city: "Bengaluru", state: "Karnataka" },
  { code: "HYB", name: "Hyderabad Deccan", city: "Hyderabad", state: "Telangana" },
  { code: "BPL", name: "Bhopal Junction", city: "Bhopal", state: "Madhya Pradesh" },
  { code: "ET", name: "Itarsi Junction", city: "Itarsi", state: "Madhya Pradesh" },
  { code: "JP", name: "Jaipur Junction", city: "Jaipur", state: "Rajasthan" },
  { code: "ADI", name: "Ahmedabad Junction", city: "Ahmedabad", state: "Gujarat" },
  { code: "LKO", name: "Lucknow Charbagh", city: "Lucknow", state: "Uttar Pradesh" },
  { code: "PNBE", name: "Patna Junction", city: "Patna", state: "Bihar" },
  { code: "KOAA", name: "Kolkata", city: "Kolkata", state: "West Bengal" },
  { code: "VSKP", name: "Visakhapatnam", city: "Visakhapatnam", state: "Andhra Pradesh" },
  { code: "ST", name: "Surat", city: "Surat", state: "Gujarat" },
  { code: "BZA", name: "Vijayawada Junction", city: "Vijayawada", state: "Andhra Pradesh" }
];

export function formatStationDisplay(station) {
  if (!station) return "";
  return `${station.name} (${station.code})`;
}

export function extractStationCode(value = "") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const parenMatch = raw.match(/\(([A-Z]{2,5})\)/i);
  if (parenMatch) return parenMatch[1].toUpperCase();
  const exactCode = INDIAN_RAILWAY_STATIONS.find(
    (s) => s.code.toUpperCase() === raw.toUpperCase() || s.name.toLowerCase() === raw.toLowerCase()
  );
  return exactCode ? exactCode.code : "";
}

export function searchIndianStations(query = "") {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return INDIAN_RAILWAY_STATIONS;

  return INDIAN_RAILWAY_STATIONS.filter(
    (s) =>
      s.code.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.city.toLowerCase().includes(q) ||
      s.state.toLowerCase().includes(q)
  );
}
