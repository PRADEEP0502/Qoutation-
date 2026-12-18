/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        charcoal: { DEFAULT: '#0C0D10', 2: '#16181D' }, // sidebar graphite
        // brand = the logo red, used for primary actions, active states and links; values live in src/index.css
        brand: { DEFAULT: 'rgb(var(--brand) / <alpha-value>)', soft: '#FFFFFF', deep: 'rgb(var(--brand-deep) / <alpha-value>)' },
        accent: { DEFAULT: '#E00710', soft: '#FF8A80' }, // logo red
        // semantic tokens: values live in src/index.css (:root and .dark)
        ink: 'rgb(var(--ink) / <alpha-value>)', soft: 'rgb(var(--soft) / <alpha-value>)', mute: 'rgb(var(--mute) / <alpha-value>)', line: 'rgb(var(--line) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)', page: 'rgb(var(--page) / <alpha-value>)', sunken: 'rgb(var(--sunken) / <alpha-value>)', hover: 'rgb(var(--hover) / <alpha-value>)',
      },
      // Segoe UI on Windows, SF Pro Display on Apple devices (-apple-system is the same family there). Neither may be
      // bundled, so phones without them (Android) fall back to the bundled Inter.
      fontFamily: {
        sans: ['"Segoe UI"', '"SF Pro Display"', '-apple-system', 'BlinkMacSystemFont', '"Inter Variable"', 'system-ui', 'Roboto', 'sans-serif'],
        display: ['"Segoe UI"', '"SF Pro Display"', '-apple-system', 'BlinkMacSystemFont', '"Inter Variable"', 'system-ui', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: { card: '0 1px 0 rgba(255,255,255,.7) inset, 0 1px 2px rgba(28,22,12,.05), 0 18px 40px -22px rgba(28,22,12,.22)' },
    },
  },
  plugins: [],
}
