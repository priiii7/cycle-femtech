import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Only the migrate commands need this; `prisma generate` works without a database.
    url: process.env.DATABASE_URL ?? "postgresql://localhost:5432/unset",
  },
});
