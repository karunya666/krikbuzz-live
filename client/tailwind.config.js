/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef8fc',
          100: '#d7eef8',
          500: '#0398dc',
          600: '#0284c7',
          700: '#0369a1',
          900: '#0b2545',
        },
      },
    },
  },
  plugins: [],
};
