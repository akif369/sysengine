import postgres from "postgres";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
const db = postgres(process.env.DATABASE_URL);
await migrate(drizzle(db), { migrationsFolder: "./sql" });
await db.end();
