const HttpError = require("../utils/HttpError");

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new HttpError(401, "UNAUTHENTICATED", "Authentication is required"));
    }
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, "FORBIDDEN", "You do not have permission to perform this action"));
    }
    return next();
  };
}

module.exports = authorizeRoles;
