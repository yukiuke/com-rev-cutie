import { runMigrations } from "../src/lib/migrate";
import { env } from "../src/lib/env";

await runMigrations(env().DATABASE_URL);
console.log("Migrations applied.");
