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
      // Inter for reading; Archivo (wide cut) for capital-letter headings, labels and numbers that should stand out.
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'system-ui', '"Segoe UI"', 'Roboto', 'sans-serif'],
        display: ['"Archivo Variable"', '"Inter Variable"', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: { card: '0 1px 0 rgba(255,255,255,.7) inset, 0 1px 2px rgba(28,22,12,.05), 0 18px 40px -22px rgba(28,22,12,.22)' },
    },
  },
  plugins: [],
}
