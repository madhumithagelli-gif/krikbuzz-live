const express = require("express");
const { rateLimit } = require("express-rate-limit");
const authenticate = require("../middleware/authenticate");
const authController = require("../controllers/authController");
const sessionController = require("../controllers/sessionController");

const router = express.Router();

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Too many authentication attempts. Please try again later.",
    },
  },
});

router.post("/signup", authRateLimit, authController.signup);
router.post("/login", authRateLimit, authController.login);
router.get("/me", authenticate, authController.me);
router.post("/logout", authenticate, sessionController.logout);

module.exports = router;
