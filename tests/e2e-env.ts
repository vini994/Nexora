// E2E suites create and clean fixtures. Always use the dedicated test database.
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
process.env.DATABASE_URL = databaseUrl;
