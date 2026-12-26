const { randomUUID } = require("node:crypto");
const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const { validateEnv } = require("../config/env");

async function createUserSession(userId, client = prisma) {
  const env = validateEnv();
  const id = randomUUID();
  const token = jwt.sign(
    { sid: id },
    env.JWT_SECRET,
    {
      algorithm: "HS256",
      subject: userId,
      expiresIn: env.JWT_EXPIRES_IN,
      issuer: "krikbuzz-live",
      audience: "krikbuzz-live-client",
    },
  );
  const payload = jwt.decode(token);
  if (!payload || typeof payload === "string" || typeof payload.exp !== "number") {
    throw new Error("Generated authentication token is missing its expiration");
  }

  const expiresAt = new Date(payload.exp * 1000);
  await client.userSession.create({
    data: { id, userId, expiresAt },
  });
  return token;
}

module.exports = { createUserSession };
