const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const prisma = require("../config/prisma");
const { validateEnv } = require("../config/env");
const HttpError = require("../utils/HttpError");

const bcryptPassword = z
  .string()
  .min(12)
  .max(128)
  .refine((password) => Buffer.byteLength(password, "utf8") <= 72, "Password must not exceed 72 UTF-8 bytes");

const signupSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: bcryptPassword,
    name: z.string().trim().min(2).max(80),
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z
      .string()
      .min(1)
      .max(128)
      .refine((password) => Buffer.byteLength(password, "utf8") <= 72, "Invalid email or password"),
  })
  .strict();

const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
};

function parseBody(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new HttpError(400, "VALIDATION_ERROR", result.error.issues[0]?.message || "Invalid request");
  }
  return result.data;
}

function createToken(user) {
  const env = validateEnv();
  return jwt.sign(
    {},
    env.JWT_SECRET,
    {
      algorithm: "HS256",
      subject: user.id,
      expiresIn: env.JWT_EXPIRES_IN,
      issuer: "krikbuzz-live",
      audience: "krikbuzz-live-client",
    },
  );
}

function serializeUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

async function signup(req, res) {
  const body = parseBody(signupSchema, req.body);
  const email = body.email.toLowerCase();
  const passwordHash = await bcrypt.hash(body.password, 12);

  try {
    const user = await prisma.user.create({
      data: {
        email,
        name: body.name,
        passwordHash,
        role: "fan",
      },
      select: publicUserSelect,
    });

    res.status(201).json({ token: createToken(user), user: serializeUser(user) });
  } catch (error) {
    if (error.code === "P2002") {
      throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists");
    }
    throw error;
  }
}

async function login(req, res) {
  const body = parseBody(loginSchema, req.body);
  const user = await prisma.user.findUnique({
    where: { email: body.email.toLowerCase() },
    select: { ...publicUserSelect, passwordHash: true },
  });

  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  res.json({ token: createToken(user), user: serializeUser(user) });
}

function me(req, res) {
  res.json({ user: req.user });
}

module.exports = { login, me, signup };
