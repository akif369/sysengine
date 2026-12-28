import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
const db = postgres(process.env.DATABASE_URL);
await migrate(drizzle(db), {
  migrationsFolder: fileURLToPath(new URL("./sql", import.meta.url)),
});
await db.end();
