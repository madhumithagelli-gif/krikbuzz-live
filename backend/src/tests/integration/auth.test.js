const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const app = require("../../app");
const prisma = require("../../config/prisma");
const { validateEnv } = require("../../config/env");
const { ensureDemoMatch } = require("../helpers/matchFixture");

const emailPrefix = `phase2-auth-${Date.now()}-${Math.random().toString(36).slice(2)}-`;
const createdUserIds = [];

function email(name) {
  return `${emailPrefix}${name}@example.test`;
}

async function createUser({ name, role = "fan", password = "StrongPassword123!" }) {
  const user = await prisma.user.create({
    data: {
      email: email(name),
      name,
      role,
      passwordHash: await bcrypt.hash(password, 4),
    },
    select: { id: true, email: true, name: true, role: true },
  });
  createdUserIds.push(user.id);
  return user;
}

function tokenFor(userId, expiresIn = "1h") {
  return jwt.sign({}, validateEnv().JWT_SECRET, {
    algorithm: "HS256",
    subject: userId,
    expiresIn,
    issuer: "krikbuzz-live",
    audience: "krikbuzz-live-client",
  });
}

describe("authentication API", () => {
  beforeAll(async () => {
    await prisma.$connect();
    await ensureDemoMatch(prisma);
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it("signs up a fan, hashes the password, and omits the hash from the response", async () => {
    const password = "StrongPassword123!";
    const response = await request(app).post("/api/auth/signup").send({
      email: email("signup").toUpperCase(),
      password,
      name: "Cricket Fan",
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toEqual({
      id: expect.any(String),
      email: email("signup"),
      name: "Cricket Fan",
      role: "fan",
    });
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body).not.toHaveProperty("user.passwordHash");

    const savedUser = await prisma.user.findUnique({ where: { id: response.body.user.id } });
    createdUserIds.push(savedUser.id);
    expect(savedUser.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, savedUser.passwordHash)).toBe(true);
  });

  it("rejects a duplicate email, including concurrent registrations", async () => {
    const userEmail = email("duplicate");
    const registration = { email: userEmail, password: "StrongPassword123!", name: "Fan Account" };
    expect((await request(app).post("/api/auth/signup").send(registration)).status).toBe(201);
    const duplicate = await request(app).post("/api/auth/signup").send(registration);
    expect(duplicate.status).toBe(409);

    const racePayload = { ...registration, email: email("concurrent") };
    const concurrent = await Promise.all([
      request(app).post("/api/auth/signup").send(racePayload),
      request(app).post("/api/auth/signup").send(racePayload),
    ]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([201, 409]);

    const stored = await prisma.user.findUnique({ where: { email: racePayload.email } });
    createdUserIds.push(stored.id);
    const firstUser = await prisma.user.findUnique({ where: { email: userEmail } });
    createdUserIds.push(firstUser.id);
  });

  it("rejects malformed email and too-short passwords", async () => {
    const badEmail = await request(app).post("/api/auth/signup").send({
      email: "not-an-email",
      password: "StrongPassword123!",
      name: "Cricket Fan",
    });
    const badPassword = await request(app).post("/api/auth/signup").send({
      email: email("weak"),
      password: "short",
      name: "Cricket Fan",
    });

    expect(badEmail.status).toBe(400);
    expect(badEmail.body.error.code).toBe("VALIDATION_ERROR");
    expect(badPassword.status).toBe(400);
  });

  it("logs in with normalized email and returns a generic error for an incorrect password", async () => {
    const password = "StrongPassword123!";
    const user = await createUser({ name: "login", password });
    const valid = await request(app).post("/api/auth/login").send({
      email: user.email.toUpperCase(),
      password,
    });
    expect(valid.status).toBe(200);
    expect(valid.body.user).toEqual(user);
    expect(valid.body).not.toHaveProperty("user.passwordHash");

    const invalid = await request(app).post("/api/auth/login").send({
      email: user.email,
      password: "WrongPassword123!",
    });
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.message).toBe("Invalid email or password");
    expect(invalid.body).not.toHaveProperty("user.passwordHash");
  });

  it("rejects missing, malformed, and expired bearer tokens", async () => {
    const user = await createUser({ name: "token" });
    const missing = await request(app).get("/api/auth/me");
    const invalid = await request(app).get("/api/auth/me").set("Authorization", "Bearer invalid.token");
    const expired = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${tokenFor(user.id, "-1s")}`);

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(expired.status).toBe(401);
  });

  it("returns the database-backed current user's public profile", async () => {
    const user = await createUser({ name: "current-user" });
    const response = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${tokenFor(user.id)}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user });
    expect(response.body.user).not.toHaveProperty("passwordHash");
  });

  it("does not allow signup role injection", async () => {
    const response = await request(app).post("/api/auth/signup").send({
      email: email("role-injection"),
      password: "StrongPassword123!",
      name: "Cricket Fan",
      role: "admin",
    });

    expect(response.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { email: email("role-injection") } })).toBeNull();
  });

  it("forbids fans and allows admins to persist a simulated delivery", async () => {
    const fan = await createUser({ name: "fan-access", role: "fan" });
    const admin = await createUser({ name: "admin-access", role: "admin" });

    const unauthenticated = await request(app).post("/api/matches/demo/simulate");
    const forbidden = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${tokenFor(fan.id)}`);
    const adminResponse = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${tokenFor(admin.id)}`);

    expect(unauthenticated.status).toBe(401);
    expect(forbidden.status).toBe(403);
    expect(adminResponse.status).toBe(200);
    expect(adminResponse.body.ball).toEqual(
      expect.objectContaining({
        matchId: "demo",
        seq: expect.any(Number),
        totalRuns: expect.any(Number),
      }),
    );
  });
});
