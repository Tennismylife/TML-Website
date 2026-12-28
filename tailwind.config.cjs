const darkShades = [600, 700, 800, 900, 950]

const themedColors = Object.fromEntries(
  ['gray', 'slate'].map((color) => [
    color,
    Object.fromEntries(darkShades.map((shade) => [
      shade,
      'rgb(var(--color-' + color + '-' + shade + ') / <alpha-value>)',
    ])),
  ]),
)

module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}',
  ],
  theme: { extend: { colors: themedColors } },
  plugins: [],
}
