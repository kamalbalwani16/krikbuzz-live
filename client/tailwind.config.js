/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        pitch: {
          50: '#eefaf3',
          100: '#d6f3e2',
          500: '#0f9d58',
          600: '#0b7e46',
          700: '#086337',
          900: '#043820',
        },
        arena: {
          950: '#070b12',
          900: '#0d1420',
          800: '#152033',
          700: '#1f2e47',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
