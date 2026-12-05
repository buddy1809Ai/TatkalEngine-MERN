/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Plus Jakarta Sans'", "'Inter'", "system-ui", "-apple-system", "sans-serif"]
      },
      colors: {
        canvas: "#F7F9FC",
        surface: "#FFFFFF",
        ink: {
          primary: "#172033",
          secondary: "#64748B",
          muted: "#94A3B8"
        },
        brand: {
          blue: "#2563EB",
          royal: "#1D4ED8",
          soft: "#EFF6FF",
          violet: "#7C3AED",
          violetSoft: "#F5F3FF"
        }
      }
    }
  },
  plugins: []
};
