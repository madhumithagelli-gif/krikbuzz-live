const express = require("express");
const authenticate = require("../middleware/authenticate");
const authorizeRoles = require("../middleware/authorizeRoles");
const HttpError = require("../utils/HttpError");

const router = express.Router();

router.post("/:id/simulate", authenticate, authorizeRoles("admin"), (req, res, next) => {
  return next(
    new HttpError(
      501,
      "SIMULATOR_NOT_IMPLEMENTED",
      "Match simulation will be implemented in a later phase",
    ),
  );
});

module.exports = router;
