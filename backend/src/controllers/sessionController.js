const prisma = require("../config/prisma");

async function listActiveSessions(req, res) {
  const now = new Date();
  const sessions = await prisma.userSession.findMany({
    where: {
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: [{ lastSeenAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
        },
      },
    },
  });
  res.json({ sessions });
}

async function logout(req, res) {
  await prisma.userSession.updateMany({
    where: {
      id: req.authSessionId,
      userId: req.user.id,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  res.status(204).end();
}

module.exports = { listActiveSessions, logout };
