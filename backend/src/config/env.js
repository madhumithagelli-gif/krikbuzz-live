const { z } = require("zod");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(5000),
    DATABASE_URL: z.string().optional(),
    SIMULATOR_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((enabled) => enabled === "true"),
    SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(100).max(3000).default(2000),
    JWT_SECRET: z.string().min(32).default("development-only-secret-change-before-production"),
    JWT_EXPIRES_IN: z
      .string()
      .regex(/^[1-9]\d*(s|m|h|d|w|y)?$/, "JWT_EXPIRES_IN must be a positive duration such as 7d")
      .default("7d"),
    FRONTEND_URL: z
      .string()
      .url()
      .default("http://localhost:5173")
      .transform((url) => new URL(url).origin),
    AI_PROVIDER: z.enum(["", "gemini", "groq", "openrouter"]).default(""),
    AI_API_KEY: z.string().optional(),
    AI_MODEL: z.string().default(""),
    AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
    GEMINI_API_KEY: z.string().optional(),
    GROQ_API_KEY: z.string().optional(),
    REDIS_URL: z.string().optional(),
    ADMIN_EMAIL: z.string().email().optional().or(z.literal("")),
    ADMIN_PASSWORD: z
      .string()
      .min(12)
      .max(128)
      .refine(
        (password) => Buffer.byteLength(password, "utf8") <= 72,
        "ADMIN_PASSWORD must not exceed 72 UTF-8 bytes",
      )
      .optional()
      .or(z.literal("")),
  })
  .superRefine((env, context) => {
    const insecureProductionSecrets = new Set([
      "development-only-secret-change-before-production",
      "replace-with-a-long-random-secret",
    ]);
    if (env.NODE_ENV === "production" && insecureProductionSecrets.has(env.JWT_SECRET)) {
      context.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message: "JWT_SECRET must be configured in production",
      });
    }

    const hasAdminEmail = Boolean(env.ADMIN_EMAIL);
    const hasAdminPassword = Boolean(env.ADMIN_PASSWORD);
    if (hasAdminEmail !== hasAdminPassword) {
      context.addIssue({
        code: "custom",
        path: [hasAdminEmail ? "ADMIN_PASSWORD" : "ADMIN_EMAIL"],
        message: "ADMIN_EMAIL and ADMIN_PASSWORD must be configured together",
      });
    }
  });

function validateEnv(source = process.env) {
  return envSchema.parse(source);
}

module.exports = { validateEnv };
