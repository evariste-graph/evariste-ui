/**
 * PostCSS runs between Vite's CSS parse step and the final bundle.
 * Two plugins:
 *  - tailwindcss: expands `@tailwind` directives in index.css into
 *    the actual utility classes used by src/**.
 *  - autoprefixer: adds vendor prefixes (-webkit-, -moz-) for CSS
 *    features that need them in older browsers. Reads the
 *    "browserslist" config, which falls back to Tailwind's default
 *    (modern evergreen) when unset.
 *
 * JavaScript note: this is a plain .js file (not .ts) because
 * PostCSS loads it with Node's native require() and doesn't go
 * through Vite's TS pipeline.
 */
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
