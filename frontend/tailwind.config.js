/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        sidebar: 'var(--bg-sidebar)',
        base: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-elevated)',
        subtle: 'var(--bg-subtle)',
        hover: 'var(--bg-subtle)',
        inset: 'var(--bg-inset)',
        border: {
          DEFAULT: 'var(--border-subtle)',
          subtle: 'var(--border-subtle)',
          strong: 'var(--border-strong)',
        },
        ink: {
          DEFAULT: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        text: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        brand: {
          crimson: 'var(--brand-crimson)',
          'crimson-hover': 'var(--brand-crimson-hover)',
          'crimson-soft': 'var(--brand-crimson-soft)',
          'crimson-border': 'var(--brand-crimson-border)',
          gold: 'var(--brand-gold)',
          'gold-soft': 'var(--brand-gold-soft)',
          'gold-border': 'var(--brand-gold-border)',
          silver: 'var(--brand-silver)',
          'silver-soft': 'var(--brand-silver-soft)',
        },
        status: {
          win: 'var(--status-win)',
          'win-soft': 'var(--status-win-soft)',
          warn: 'var(--status-warn)',
          'warn-soft': 'var(--status-warn-soft)',
          danger: 'var(--status-danger)',
          'danger-soft': 'var(--status-danger-soft)',
          info: 'var(--status-info)',
          'info-soft': 'var(--status-info-soft)',
        },
        accent: {
          DEFAULT: 'var(--brand-crimson)',
          hover: 'var(--brand-crimson-hover)',
          soft: 'var(--brand-crimson-soft)',
        },
        positive: {
          DEFAULT: 'var(--status-win)',
          soft: 'var(--status-win-soft)',
        },
        warning: {
          DEFAULT: 'var(--status-warn)',
          soft: 'var(--status-warn-soft)',
        },
        danger: {
          DEFAULT: 'var(--status-danger)',
          soft: 'var(--status-danger-soft)',
        },
      },
      fontFamily: {
        display: ['Barlow Condensed', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        sm: '6px',
        md: '8px',
        lg: '10px',
        xl: '12px',
      },
      boxShadow: {
        surface: 'var(--shadow-surface)',
        elevated: 'var(--shadow-elevated)',
      },
    },
  },
  plugins: [],
};
