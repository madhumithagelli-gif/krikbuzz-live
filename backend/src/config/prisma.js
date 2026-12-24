const { PrismaClient } = require("@prisma/client");

const globalForPrisma = global;

const prisma =
  globalForPrisma.__krikbuzzPrisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "test"
        ? []
        : process.env.NODE_ENV === "development"
          ? ["warn", "error"]
          : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__krikbuzzPrisma = prisma;
}

module.exports = prisma;
