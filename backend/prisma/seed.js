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

  const teams = [
    {
      name: "India",
      players: [
        ["Rohit Sharma", "batter"],
        ["Shubman Gill", "batter"],
        ["Virat Kohli", "batter"],
        ["Suryakumar Yadav", "batter"],
        ["KL Rahul", "wicketkeeper"],
        ["Hardik Pandya", "all_rounder"],
        ["Ravindra Jadeja", "all_rounder"],
        ["Axar Patel", "all_rounder"],
        ["Jasprit Bumrah", "bowler"],
        ["Mohammed Siraj", "bowler"],
        ["Kuldeep Yadav", "bowler"],
      ],
    },
    {
      name: "Australia",
      players: [
        ["David Warner", "batter"],
        ["Travis Head", "batter"],
        ["Steve Smith", "batter"],
        ["Mitchell Marsh", "all_rounder"],
        ["Glenn Maxwell", "all_rounder"],
        ["Alex Carey", "wicketkeeper"],
        ["Cameron Green", "all_rounder"],
        ["Pat Cummins", "bowler"],
        ["Mitchell Starc", "bowler"],
        ["Josh Hazlewood", "bowler"],
        ["Adam Zampa", "bowler"],
      ],
    },
  ];

  for (const team of teams) {
    for (const [index, [name, role]] of team.players.entries()) {
      await prisma.player.upsert({
        where: { team_name: { team: team.name, name } },
        update: { role, battingOrder: index + 1 },
        create: { team: team.name, name, role, battingOrder: index + 1 },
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
