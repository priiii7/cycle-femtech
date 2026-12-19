// Vercel serverless function: every request is rewritten here (vercel.json).
// The handler is bundled by `tsup` into dist/ during the build.
export { default } from "../dist/vercel.js";
