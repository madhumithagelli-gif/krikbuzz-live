const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const { validateEnv } = require("../config/env");
const HttpError = require("../utils/HttpError");

const currentUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
};

async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
  if (!match) {
    return next(new HttpError(401, "UNAUTHENTICATED", "Authentication is required"));
  }

  let payload;
  try {
    const env = validateEnv();
    payload = jwt.verify(match[1], env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "krikbuzz-live",
      audience: "krikbuzz-live-client",
    });
  } catch {
    return next(new HttpError(401, "INVALID_TOKEN", "The authentication token is invalid or expired"));
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    typeof payload.sub !== "string" ||
    typeof payload.sid !== "string"
  ) {
    return next(new HttpError(401, "INVALID_TOKEN", "The authentication token is invalid or expired"));
  }

  const now = new Date();
  const session = await prisma.userSession.findFirst({
    where: {
      id: payload.sid,
      userId: payload.sub,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    select: {
      id: true,
      user: { select: currentUserSelect },
    },
  });
  if (!session) {
    return next(new HttpError(401, "INVALID_TOKEN", "The authentication token is invalid or expired"));
  }

  const updatedSession = await prisma.userSession.updateMany({
    where: {
      id: session.id,
      userId: payload.sub,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { lastSeenAt: now },
  });
  if (updatedSession.count !== 1) {
    return next(new HttpError(401, "INVALID_TOKEN", "The authentication token is invalid or expired"));
  }

  req.user = session.user;
  req.authSessionId = session.id;
  return next();
}

module.exports = authenticate;
