/**
 * Every colour scale reads a CSS variable from src/theme.css, so one class (bg-slate-50, text-rose-700, …) works in
 * both the light and the dark theme. `ink` is the exception: it is always dark, for the sidebar, tooltips and toasts.
 */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const scale = (name, steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) =>
  Object.fromEntries(steps.map((s) => [s, v(`${name}-${s}`)]));

module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        slate: scale('slate'),
        brand: scale('brand'),
        violet: scale('violet'),
        rose: scale('rose'),
        emerald: scale('emerald'),
        amber: scale('amber'),
        sky: scale('sky'),
        teal: scale('teal'),
        lavender: scale('lavender', [50, 100, 200, 300]),
        page: v('page'),
        surface: { DEFAULT: v('surface'), 2: v('surface-2') },
        ink: { 50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#94a3b8', 500: '#64748b', 600: '#475569', 700: '#334155', 800: '#1e293b', 850: '#141c2f', 900: '#0f172a', 950: '#070b17' },
      },
      fontFamily: { sans: ['"Inter Variable"', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif'] },
      boxShadow: {
        soft: '0 1px 2px rgb(15 23 42 / 0.04), 0 4px 16px rgb(15 23 42 / 0.05)',
        lift: '0 2px 4px rgb(15 23 42 / 0.05), 0 16px 36px -8px rgb(79 70 229 / 0.22)',
        glow: '0 0 0 1px rgb(99 102 241 / 0.25), 0 8px 24px -6px rgb(99 102 241 / 0.55)',
      },
      borderRadius: { '4xl': '2rem' },
    },
  },
  plugins: [],
};
