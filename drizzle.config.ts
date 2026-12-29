import { defineConfig } from "drizzle-kit";
import { loadLocalEnv } from "./db/load-env";

loadLocalEnv();

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://pln_user:pln_local_dev_pass@localhost:5432/pln_monitoring",
  },
  strict: true,
  verbose: true,
});
