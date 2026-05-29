import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0b0d10",
        bg2: "#11141a",
        ink: "#f4f5f7",
        dim: "#9aa1ac",
        faint: "#5b626d",
        line: "rgba(255,255,255,0.08)",
        lineStrong: "rgba(255,255,255,0.16)",
        pos: "#4ade80",
        neg: "#ef4444",
        accent: "#7c9cff",
        glass: "rgba(15,17,22,0.22)",
      },
      fontFamily: {
        sans: ['"Inter Tight"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
        serif: ['"Instrument Serif"', "serif"],
      },
      keyframes: {
        pulse: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.35" },
        },
      },
      animation: {
        pulseDot: "pulse 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
