const { validateEnv } = require("../../config/env");

describe("environment validation", () => {
  it("keeps port 5000 as the default when PORT is not configured", () => {
    expect(validateEnv({ NODE_ENV: "test" }).PORT).toBe(5000);
  });

  it("rejects the development JWT secret in production", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        JWT_SECRET: "development-only-secret-change-before-production",
      }),
    ).toThrow();

    expect(() =>
      validateEnv({
        NODE_ENV: "production",
        JWT_SECRET: "replace-with-a-long-random-secret",
      }),
    ).toThrow();
  });

  it("rejects an incomplete admin environment configuration", () => {
    expect(() =>
      validateEnv({
        NODE_ENV: "test",
        ADMIN_EMAIL: "admin@example.com",
      }),
    ).toThrow();
  });
});
