const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const app = require("../../app");
const prisma = require("../../config/prisma");
const { createTestToken } = require("../helpers/authToken");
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

const tokenFor = createTestToken;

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

    const sessionId = jwt.decode(response.body.token).sid;
    expect(
      await prisma.userSession.findUnique({ where: { id: sessionId } }),
    ).toEqual(
      expect.objectContaining({
        userId: savedUser.id,
        revokedAt: null,
        expiresAt: expect.any(Date),
      }),
    );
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
    const expiredToken = await tokenFor(user.id, "-1s");
    const expired = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`);

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(expired.status).toBe(401);
  });

  it("returns the database-backed current user's public profile", async () => {
    const user = await createUser({ name: "current-user" });
    const response = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${await tokenFor(user.id)}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user });
    expect(response.body.user).not.toHaveProperty("passwordHash");
  });

  it("lists active sessions only for admins and revokes the current session on logout", async () => {
    const fan = await createUser({ name: "session-fan" });
    const admin = await createUser({ name: "session-admin", role: "admin" });
    const fanToken = await tokenFor(fan.id);
    const adminToken = await tokenFor(admin.id);

    const unauthenticated = await request(app).get("/api/admin/sessions");
    const forbidden = await request(app)
      .get("/api/admin/sessions")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(unauthenticated.status).toBe(401);
    expect(forbidden.status).toBe(403);

    const listed = await request(app)
      .get("/api/admin/sessions")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listed.status).toBe(200);
    expect(listed.body.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          user: expect.objectContaining({
            id: fan.id,
            email: fan.email,
            name: fan.name,
            role: "fan",
          }),
          lastSeenAt: expect.any(String),
          expiresAt: expect.any(String),
        }),
      ]),
    );
    expect(JSON.stringify(listed.body.sessions)).not.toContain(fanToken);
    expect(JSON.stringify(listed.body.sessions)).not.toContain("passwordHash");

    const fanSessionId = jwt.decode(fanToken).sid;
    const logout = await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(logout.status).toBe(204);

    const currentUser = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(currentUser.status).toBe(401);
    expect((await prisma.userSession.findUnique({ where: { id: fanSessionId } })).revokedAt).toEqual(
      expect.any(Date),
    );

    const refreshed = await request(app)
      .get("/api/admin/sessions")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(refreshed.body.sessions.map((session) => session.user.id)).not.toContain(fan.id);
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
    const fanToken = await tokenFor(fan.id);
    const adminToken = await tokenFor(admin.id);

    const unauthenticated = await request(app).post("/api/matches/demo/simulate");
    const forbidden = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`);
    const adminResponse = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`);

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
