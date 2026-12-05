/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        charcoal: { DEFAULT: '#121314', 2: '#232427' }, // logo black
        // primary actions are ink (black, or warm white in dark mode); the logo red is an accent used sparingly
        brand: { DEFAULT: 'rgb(var(--brand) / <alpha-value>)', soft: '#FFFFFF', deep: 'rgb(var(--brand-deep) / <alpha-value>)' },
        accent: { DEFAULT: '#E00710', soft: '#FF8A80' }, // logo red
        // semantic tokens: values live in src/index.css (:root and .dark)
        ink: 'rgb(var(--ink) / <alpha-value>)', soft: 'rgb(var(--soft) / <alpha-value>)', mute: 'rgb(var(--mute) / <alpha-value>)', line: 'rgb(var(--line) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)', page: 'rgb(var(--page) / <alpha-value>)', sunken: 'rgb(var(--sunken) / <alpha-value>)', hover: 'rgb(var(--hover) / <alpha-value>)',
      },
      // San Francisco on Apple devices (-apple-system resolves to SF Pro; SF is licensed for Apple platforms only, so it is not bundled).
      // Inter is the closest widely available match and is used on Windows/Android.
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"SF Pro Display"', '"Inter Variable"', 'Inter', 'system-ui', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: { card: '0 1px 1px rgba(20,20,20,.03), 0 2px 6px rgba(20,20,20,.04), 0 14px 32px -14px rgba(20,20,20,.12)' },
    },
  },
  plugins: [],
}
