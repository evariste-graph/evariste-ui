/// <reference types="vite/client" />

/*
 * This triple-slash directive is a TypeScript-specific syntax that
 * tells `tsc` to pull in another declaration file at compile time.
 * `vite/client` ships the types for `import.meta.env`, Vite's
 * glob imports, HMR, and the client runtime. Without this file
 * `import.meta.env.VITE_FOO` is typed `any` (and strict mode would
 * reject even reading it).
 */
