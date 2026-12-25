const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../.env.test"), quiet: true });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Backend integration tests require TEST_DATABASE_URL in backend/.env.test; use a dedicated database with 'test' in its name.",
  );
}

let databaseName;
try {
  databaseName = decodeURIComponent(new URL(testDatabaseUrl).pathname.replace(/^\//, ""));
} catch {
  throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL connection URL.");
}

if (!/(^|[_-])test($|[_-])/i.test(databaseName)) {
  throw new Error("Refusing to run tests: TEST_DATABASE_URL must target a database whose name includes 'test'.");
}

process.env.DATABASE_URL = testDatabaseUrl;
process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "integration-test-secret-only-not-for-production";
