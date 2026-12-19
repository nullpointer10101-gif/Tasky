/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class', '[data-theme="dark"]'],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Space Grotesk"', '"Plus Jakarta Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        'surface-soft': 'var(--surface-muted)',
        'surface-hover': 'var(--surface-hover)',
        border: 'var(--border)',
        'border-strong': 'var(--border-strong)',
        ink: 'var(--ink)',
        'ink-soft': 'var(--ink-soft)',
        'ink-faint': 'var(--ink-muted)',
        brand: 'var(--accent)',
        'brand-soft': 'var(--accent-soft)',
        'brand-ink': 'var(--accent-ink)',
        success: 'var(--mint)',
        'success-soft': 'var(--mint-soft)',
        danger: 'var(--rose)',
        'danger-soft': 'var(--rose-soft)',
        warning: 'var(--amber)',
        'warning-soft': 'var(--amber-soft)',
        sky: 'var(--sky)',
      },
      backgroundImage: {
        'gradient-primary': 'linear-gradient(135deg, #2563EB 0%, #0EA5E9 100%)',
        'gradient-blue': 'linear-gradient(135deg, #2563EB 0%, #06B6D4 100%)',
        'gradient-emerald': 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
      },
      borderRadius: {
        '2xl': '16px',
        '3xl': '22px',
        'pill': '999px',
      },
      boxShadow: {
        'soft': 'var(--shadow-card)',
        'float': 'var(--shadow-float)',
      }
    },
  },
  plugins: [],
}
