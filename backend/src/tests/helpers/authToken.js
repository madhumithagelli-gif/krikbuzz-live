const { randomUUID } = require("node:crypto");
const jwt = require("jsonwebtoken");
const prisma = require("../../config/prisma");
const { validateEnv } = require("../../config/env");

async function createTestToken(userId, expiresIn = "1h") {
  const sessionId = randomUUID();
  const token = jwt.sign(
    { sid: sessionId },
    validateEnv().JWT_SECRET,
    {
      algorithm: "HS256",
      subject: userId,
      expiresIn,
      issuer: "krikbuzz-live",
      audience: "krikbuzz-live-client",
    },
  );
  const payload = jwt.decode(token);
  if (
    payload &&
    typeof payload === "object" &&
    typeof payload.exp === "number" &&
    payload.exp * 1000 > Date.now()
  ) {
    await prisma.userSession.create({
      data: {
        id: sessionId,
        userId,
        expiresAt: new Date(payload.exp * 1000),
      },
    });
  }
  return token;
}

module.exports = { createTestToken };
