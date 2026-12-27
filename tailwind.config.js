/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        'rzp-navy': '#0f766e',
        'rzp-blue': '#0f766e',
        'rzp-blue-dark': '#115e59',
        'rzp-text': '#3d2c1e',
        'rzp-bg': '#f6e8d8',
        'rzp-success': '#2e6b4f',
        'rzp-error': '#b3401f',
        'rzp-warning': '#9a6700',
      },
    },
  },
  plugins: [],
}

