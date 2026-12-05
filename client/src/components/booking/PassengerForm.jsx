const RAILWAY_ROLE = {
  noun: "Passenger",
  prefLabel: "Berth Pref",
  options: ["LB", "MB", "UB", "SL", "SU", "NA"]
};

export function validatePassengerEntries(passengers = []) {
  const errors = {};
  passengers.forEach((p, idx) => {
    const cleanName = String(p?.name || "").trim();
    const ageNum = Number(p?.age);
    const rowErr = {};
    if (cleanName.length < 2 || cleanName.length > 80) {
      rowErr.name = "Enter full name (2–80 chars)";
    }
    if (!Number.isInteger(ageNum) || ageNum < 1 || ageNum > 120) {
      rowErr.age = "Age must be 1–120";
    }
    if (Object.keys(rowErr).length > 0) {
      errors[idx] = rowErr;
    }
  });
  return errors;
}

export default function PassengerForm({
  selectedUnits = [],
  passengers = [],
  onChangePassenger,
  validationErrors = {}
}) {
  const role = RAILWAY_ROLE;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-bold text-[#172033]">{role.noun} Details</span>
        <span className="font-medium text-[#64748B]">
          {passengers.length} of {selectedUnits.length} required
        </span>
      </div>

      <div className="space-y-2.5">
        {selectedUnits.map((unit, idx) => {
          const p = passengers[idx] || { name: "", age: 22, preference: "NA" };
          const rowErr = validationErrors[idx] || {};
          const nameId = `passenger-name-${idx}`;
          const ageId = `passenger-age-${idx}`;
          const prefId = `passenger-pref-${idx}`;

          return (
            <div
              key={unit.id}
              className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-mono font-bold text-[#2563EB]">
                  {role.noun} #{idx + 1} • {unit.unitCode}
                </span>
                <span className="font-semibold text-[#64748B]">
                  {unit.priceInr === 0 ? "Free Slot" : `₹${unit.priceInr}`}
                </span>
              </div>

              <div>
                <label htmlFor={nameId} className="mb-1 block text-[11px] font-medium text-[#64748B]">
                  Full Name
                </label>
                <input
                  id={nameId}
                  type="text"
                  required
                  value={p.name}
                  aria-invalid={Boolean(rowErr.name)}
                  aria-describedby={rowErr.name ? `${nameId}-err` : undefined}
                  onChange={(e) => onChangePassenger(idx, "name", e.target.value)}
                  placeholder={`${role.noun} full name`}
                  className="te-input"
                />
                {rowErr.name && (
                  <p id={`${nameId}-err`} className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {rowErr.name}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor={ageId} className="mb-1 block text-[11px] font-medium text-[#64748B]">
                    Age
                  </label>
                  <input
                    id={ageId}
                    type="number"
                    min={1}
                    max={120}
                    required
                    value={p.age}
                    aria-invalid={Boolean(rowErr.age)}
                    aria-describedby={rowErr.age ? `${ageId}-err` : undefined}
                    onChange={(e) => onChangePassenger(idx, "age", e.target.value)}
                    className="te-input"
                  />
                  {rowErr.age && (
                    <p id={`${ageId}-err`} className="mt-1 text-[11px] font-medium text-[#DC2626]">
                      {rowErr.age}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor={prefId} className="mb-1 block text-[11px] font-medium text-[#64748B]">
                    {role.prefLabel}
                  </label>
                  <select
                    id={prefId}
                    value={p.preference || "NA"}
                    onChange={(e) => onChangePassenger(idx, "preference", e.target.value)}
                    className="te-input px-2.5"
                  >
                    {!role.options.includes(p.preference) && p.preference && (
                      <option value={p.preference}>{p.preference}</option>
                    )}
                    {role.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
