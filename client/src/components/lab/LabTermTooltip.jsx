import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

/**
 * Compact educational term helper usable on both desktop hover/focus and mobile tap.
 * Portals and clamps horizontally within viewport bounds so 320px mobile never clips.
 */
export default function LabTermTooltip({ term, definition }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 12 });
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const width = 224;
    const clampedLeft = Math.max(
      12,
      Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2)
    );
    const placeBelow = rect.top < 110;
    setCoords({
      left: clampedLeft,
      top: placeBelow ? rect.bottom + 8 : rect.top - 8,
      placeBelow
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();

    const handleOutside = (e) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target) &&
        (!popoverRef.current || !popoverRef.current.contains(e.target))
      ) {
        setOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleViewportChange = () => updatePosition();

    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEscape);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [open]);

  return (
    <span className="inline-flex items-center align-middle">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        aria-label={`${term}: ${definition}`}
        aria-expanded={open}
        title={definition}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#64748B] transition hover:bg-[#EFF6FF] hover:text-[#2563EB]"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            ref={popoverRef}
            role="note"
            style={{
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              transform: coords.placeBelow ? "none" : "translateY(-100%)"
            }}
            className="fixed z-50 w-56 rounded-xl border border-[#E2E8F0] bg-white p-2.5 text-left text-[11px] font-normal leading-relaxed text-[#172033] shadow-lg"
          >
            <strong className="block font-bold text-[#172033]">{term}</strong>
            <span className="mt-0.5 block text-[#64748B]">{definition}</span>
          </span>,
          document.body
        )}
    </span>
  );
}
