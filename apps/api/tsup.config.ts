import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts", "src/vercel.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  sourcemap: true,
  // Internal packages ship TypeScript source, so bundle them into the output.
  noExternal: [/^@femtech\//],
  // ...but keep their runtime dependencies external. pg is CommonJS and breaks when
  // bundled into ESM; Prisma ships its own WASM. These must be in "dependencies" below.
  external: ["pg", /^@prisma\//, "hash-wasm", "zod"],
});
