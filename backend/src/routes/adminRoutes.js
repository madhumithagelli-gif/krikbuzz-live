const express = require("express");
const authenticate = require("../middleware/authenticate");
const authorizeRoles = require("../middleware/authorizeRoles");
const { listActiveSessions } = require("../controllers/sessionController");

const router = express.Router();

router.get("/sessions", authenticate, authorizeRoles("admin"), listActiveSessions);

module.exports = router;
