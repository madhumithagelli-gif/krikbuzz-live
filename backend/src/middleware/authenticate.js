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

  if (!payload || typeof payload !== "object" || typeof payload.sub !== "string") {
    return next(new HttpError(401, "INVALID_TOKEN", "The authentication token is invalid or expired"));
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: currentUserSelect,
  });
  if (!user) {
    return next(new HttpError(401, "INVALID_TOKEN", "The authentication token is invalid or expired"));
  }

  req.user = user;
  return next();
}

module.exports = authenticate;
