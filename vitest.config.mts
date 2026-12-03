import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Next.js enforces "server-only" at build time; in tests it is a no-op.
      "server-only": path.resolve(import.meta.dirname, "tests/support/server-only.ts"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    // Integration tests share one database; run files serially.
    fileParallelism: false,
    testTimeout: 30000,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "warn",
      // A MongoDB replica set (transactions). Tests wipe this database: never point it at real data.
      MONGODB_URI: process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0",
      MONGODB_DB: process.env.TEST_MONGODB_DB ?? "fito_test",
      APP_URL: "http://localhost:3000",
      SIGNUP_ACCESS_CODE: "",
      GEMINI_API_KEY: "",
      AI_PROVIDER: "gemini",
    },
    hookTimeout: 60000,
  },
});
