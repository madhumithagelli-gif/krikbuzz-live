const { validateEnv } = require("../../config/env");

describe("environment validation", () => {
  it("keeps port 5000 as the default when PORT is not configured", () => {
    expect(validateEnv({ NODE_ENV: "test" }).PORT).toBe(5000);
  });

  it("normalizes the frontend URL to its origin", () => {
    expect(
      validateEnv({
        NODE_ENV: "test",
        FRONTEND_URL: "https://krikbuzz-live-red-gamma.vercel.app/",
      }).FRONTEND_URL,
    ).toBe("https://krikbuzz-live-red-gamma.vercel.app");
  });

  it("defaults the simulator to two seconds and rejects intervals over three seconds", () => {
    expect(validateEnv({ NODE_ENV: "development" })).toEqual(
      expect.objectContaining({
        SIMULATOR_ENABLED: true,
        SIMULATOR_INTERVAL_MS: 2000,
      }),
    );
    expect(() =>
      validateEnv({
        NODE_ENV: "development",
        SIMULATOR_INTERVAL_MS: "3001",
      }),
    ).toThrow();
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
