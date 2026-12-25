const demoTeams = {
  India: [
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
  Australia: [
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
};

async function ensureDemoMatch(client) {
  await client.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      title: "India vs Australia",
      venue: "Krikbuzz Demo Centre",
      status: "live",
      format: "T20",
      teamA: "India",
      teamB: "Australia",
    },
  });
  for (const [team, players] of Object.entries(demoTeams)) {
    for (const [index, [name, role]] of players.entries()) {
      await client.player.upsert({
        where: { team_name: { team, name } },
        update: { role, battingOrder: index + 1 },
        create: { team, name, role, battingOrder: index + 1 },
      });
    }
  }
}

async function createTestMatch(client, id) {
  const teamA = `${id} Team A`;
  const teamB = `${id} Team B`;
  await client.match.create({
    data: {
      id,
      title: `${teamA} vs ${teamB}`,
      status: "live",
      format: "T20",
      teamA,
      teamB,
    },
  });
  for (const team of [teamA, teamB]) {
    const players = Array.from({ length: 11 }, (_, index) => ({
      team,
      name: `${team} Player ${index + 1}`,
      role: index >= 5 && index <= 7 ? "all_rounder" : index >= 8 ? "bowler" : "batter",
      battingOrder: index + 1,
    }));
    await client.player.createMany({ data: players });
  }
  return { id, teamA, teamB };
}

module.exports = { createTestMatch, ensureDemoMatch };
