import { useState, useEffect, useRef, useId } from "react";
import { MapPin, X } from "lucide-react";
import { searchIndianStations, formatStationDisplay } from "../../data/indianRailwayStations";

/**
 * Keyboard-accessible Indian Railway station search combobox.
 * Searches by station code (NGP), station name (Nagpur), or city name (Mumbai).
 */
export default function StationAutocomplete({
  id,
  label,
  value,
  onChange,
  placeholder = "City, Station Name, or Code",
  excludeCode = ""
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapperRef = useRef(null);
  const listId = useId();

  const suggestions = searchIndianStations(value);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const selectStation = (station) => {
    onChange(formatStationDisplay(station));
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      setActiveIndex(0);
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (suggestions.length ? (prev + 1) % suggestions.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        suggestions.length ? (prev <= 0 ? suggestions.length - 1 : prev - 1) : -1
      );
    } else if (e.key === "Enter" && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      selectStation(suggestions[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-[#64748B]">
        {label}
      </label>
      <div className="relative">
        <MapPin
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
          aria-hidden="true"
        />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={
            open && activeIndex >= 0 && suggestions[activeIndex]
              ? `${listId}-opt-${suggestions[activeIndex].code}`
              : undefined
          }
          value={value}
          onFocus={() => {
            setOpen(true);
            setActiveIndex(-1);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="te-input pl-9 pr-8 text-xs font-medium"
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              setActiveIndex(-1);
            }}
            aria-label={`Clear ${label}`}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172033]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute left-0 right-0 z-40 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-[0_12px_28px_rgba(15,23,42,0.12)]"
        >
          <div className="px-2 py-1 text-[10px] font-medium text-[#64748B]">
            Illustrative demo stations (type code, name, or city)
          </div>

          {suggestions.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-[#64748B]">
              No matching station found. Clear to see all 20 stations.
            </div>
          ) : (
            suggestions.map((station, idx) => {
              const isHighlighted = idx === activeIndex;
              const isSameAsOther =
                excludeCode && station.code.toUpperCase() === excludeCode.toUpperCase();
              return (
                <button
                  key={station.code}
                  id={`${listId}-opt-${station.code}`}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectStation(station);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    isHighlighted
                      ? "bg-[#EFF6FF] text-[#172033]"
                      : "text-[#172033] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#172033]">{station.name}</div>
                    <div className="truncate text-[10px] text-[#64748B]">
                      {station.city}, {station.state}
                      {isSameAsOther ? " • Same as selected station" : ""}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-[#DBEAFE] bg-[#EFF6FF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#2563EB]">
                    {station.code}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
