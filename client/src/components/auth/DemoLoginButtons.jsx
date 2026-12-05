import { useState } from "react";
import { useAuth } from "../../context/AuthContext";

export default function DemoLoginButtons({ onError }) {
  const { demoLogin } = useAuth();
  const [busyPersona, setBusyPersona] = useState("");

  const handleDemo = async (persona) => {
    setBusyPersona(persona);
    if (onError) onError("");
    try {
      await demoLogin(persona);
    } catch (err) {
      if (onError) onError(err.message || `Failed demo sign-in for ${persona}`);
    } finally {
      setBusyPersona("");
    }
  };

  return (
    <div className="grid grid-cols-2 gap-2.5">
      <button
        type="button"
        disabled={Boolean(busyPersona)}
        onClick={() => handleDemo("Aman")}
        className="min-h-[44px] rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#1D4ED8] disabled:opacity-60"
      >
        {busyPersona === "Aman" ? "Signing in..." : "Demo as Aman"}
      </button>
      <button
        type="button"
        disabled={Boolean(busyPersona)}
        onClick={() => handleDemo("Priya")}
        className="min-h-[44px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#172033] transition hover:bg-[#EFF6FF] hover:text-[#2563EB] disabled:opacity-60"
      >
        {busyPersona === "Priya" ? "Signing in..." : "Demo as Priya"}
      </button>
    </div>
  );
}
