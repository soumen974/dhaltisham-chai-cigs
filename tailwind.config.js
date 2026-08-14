/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        dusk: '#241a2e',
        ember: '#e8632c',
        amber: '#f2a154',
        cream: '#f6ead9',
        tapri: '#3a2417',
        lantern: '#ffd27a',
      },
      fontFamily: {
        display: ['"Baloo 2"', 'sans-serif'],
        hindi: ['"Tiro Devanagari Hindi"', 'serif'],
        body: ['"Poppins"', 'sans-serif'],
      },
      boxShadow: {
        wood: '0 6px 24px rgba(0,0,0,0.45)',
      },
      keyframes: {
        flicker: {
          '0%, 100%': { opacity: 1 },
          '45%': { opacity: 0.75 },
          '50%': { opacity: 0.9 },
          '55%': { opacity: 0.7 },
        },
        drift: {
          '0%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-3px)' },
          '100%': { transform: 'translateY(0px)' },
        },
      },
      animation: {
        flicker: 'flicker 3.2s ease-in-out infinite',
        drift: 'drift 4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
