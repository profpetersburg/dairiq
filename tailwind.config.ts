import type { Config } from 'tailwindcss';

/*
  Colour ramps are declared as CSS variables in app/globals.css and referenced here
  with the `<alpha-value>` placeholder so opacity modifiers (`bg-brand-600/20`)
  keep working.
*/
const ramp = (name: string, shades: number[]) =>
  Object.fromEntries(
    shades.map((shade) => [shade, `hsl(var(--${name}-${shade}) / <alpha-value>)`])
  );

const config: Config = {
  darkMode: ['class'],
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-dm-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-head)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'monospace'],
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic':
          'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        tile: 'var(--radius-tile)',
        panel: 'var(--radius-panel)',
        /* Buttons are fully-rounded pills per theme spec. */
        pill: '999px',
        /* Cards sit at 20px per theme spec; legacy radii folded onto the scale. */
        '2xl': '1.25rem',
        '3xl': '1.5rem',
      },
      boxShadow: {
        /* Legacy depth folded onto the three-step elevation scale. */
        sm: 'var(--elevation-1)',
        DEFAULT: 'var(--elevation-1)',
        md: 'var(--elevation-2)',
        lg: 'var(--elevation-2)',
        xl: 'var(--elevation-3)',
        '2xl': 'var(--elevation-3)',
      },
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        surface: 'hsl(var(--surface))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          foreground: 'hsl(var(--success-foreground))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          foreground: 'hsl(var(--warning-foreground))',
        },
        info: {
          DEFAULT: 'hsl(var(--info))',
          foreground: 'hsl(var(--info-foreground))',
        },
        /* Theme-specific tokens (2026 restyle) */
        'accent-soft': 'hsl(var(--accent-soft))',
        'accent-soft-foreground': 'hsl(var(--accent-soft-foreground))',
        'success-bg': 'hsl(var(--success-bg))',
        'success-text': 'hsl(var(--success-text))',
        'dark-card': 'hsl(var(--dark-section-card))',
        'dark-text': 'hsl(var(--dark-section-text))',
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
        },
        brand: ramp('brand', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]),
        leaf: ramp('leaf', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
        gold: ramp('gold', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
        neutral: ramp('neutral', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]),
        infoRamp: ramp('info', [50, 400, 500, 600, 700]),
        danger: ramp('danger', [50, 400, 500, 600, 700]),
      },
      /* 8px spacing rhythm — Tailwind's default scale already matches, these are
         the named steps the design system documents. */
      spacing: {
        gutter: '1.25rem',
        'section-sm': '3rem',
        'section': '5rem',
        'section-lg': '7rem',
      },
      maxWidth: {
        prose: '68ch',
        shell: '90rem',
      },
      minHeight: {
        touch: '2.75rem',
      },
      minWidth: {
        touch: '2.75rem',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(16px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          from: { backgroundPosition: '200% 0' },
          to: { backgroundPosition: '-200% 0' },
        },
        marquee: {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(-50%)' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'fade-up': 'fade-up 0.6s cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 2.4s linear infinite',
        marquee: 'marquee 38s linear infinite',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};
export default config;
