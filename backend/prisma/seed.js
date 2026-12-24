const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  if (Boolean(process.env.ADMIN_EMAIL) !== Boolean(process.env.ADMIN_PASSWORD)) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD must be configured together");
  }

  if (
    process.env.ADMIN_PASSWORD &&
    (process.env.ADMIN_PASSWORD.length < 12 ||
      Buffer.byteLength(process.env.ADMIN_PASSWORD, "utf8") > 72)
  ) {
    throw new Error("ADMIN_PASSWORD must be 12 or more characters and no more than 72 UTF-8 bytes");
  }

  await prisma.match.upsert({
    where: { id: "demo" },
    update: {
      title: "India vs Australia",
      venue: "Demo International Stadium",
      status: "live",
      format: "T20",
      teamA: "India",
      teamB: "Australia",
    },
    create: {
      id: "demo",
      title: "India vs Australia",
      venue: "Demo International Stadium",
      status: "live",
      format: "T20",
      teamA: "India",
      teamB: "Australia",
    },
  });

  const inningsId = "demo-innings-1";
  await prisma.innings.upsert({
    where: { matchId_inningsId: { matchId: "demo", inningsId } },
    update: {},
    create: {
      inningsId,
      matchId: "demo",
      battingTeam: "India",
      bowlingTeam: "Australia",
      number: 1,
    },
  });

  const teams = [
    ["India", ["Rohit Sharma", "Virat Kohli", "Suryakumar Yadav"]],
    ["Australia", ["David Warner", "Steve Smith", "Pat Cummins"]],
  ];

  for (const [team, players] of teams) {
    for (const name of players) {
      await prisma.player.upsert({
        where: { team_name: { team, name } },
        update: {},
        create: { team, name },
      });
    }
  }

  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
    await prisma.user.upsert({
      where: { email: process.env.ADMIN_EMAIL.trim().toLowerCase() },
      update: { passwordHash, role: "admin" },
      create: {
        email: process.env.ADMIN_EMAIL.trim().toLowerCase(),
        passwordHash,
        name: "Administrator",
        role: "admin",
      },
    });
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
