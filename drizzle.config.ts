import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./drizzle/schema.ts",
  out: "./drizzle/migrations",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://cutie:cutie_dev_password@127.0.0.1:5432/comrevcutie",
  },
  strict: true,
  verbose: true,
});
