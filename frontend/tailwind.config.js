/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
      },
      colors: {
        primary: {
          50: '#fdf4f5',
          100: '#fbe7ea',
          200: '#f5ccd4',
          300: '#eba5b3',
          400: '#d77b8f',
          500: '#be576f',
          600: '#a33f57',
          700: '#873046',
          800: '#6f283b',
          900: '#5a2131',
        },
        salon: {
          50: '#fbf8f2',
          100: '#f4ecdf',
          200: '#e8d8be',
          300: '#d8bc8e',
          400: '#cca363',
          500: '#c08c42',
          600: '#a37130',
          700: '#805626',
        },
        espresso: {
          800: '#2d211d',
          900: '#1c1412',
          950: '#120d0b',
        },
      },
    },
  },
  plugins: [],
}
