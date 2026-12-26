const HttpError = require("../utils/HttpError");

function notFound(req, res) {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl} was not found`,
    },
  });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const status = err.statusCode || err.status || 500;
  if (status >= 500) {
    console.error("Unhandled request error", {
      method: req.method,
      path: req.path,
      code: typeof err.code === "string" ? err.code : "INTERNAL_SERVER_ERROR",
    });
  }

  const trustedError = err instanceof HttpError;
  const code = trustedError
    ? err.code
    : status >= 500
      ? "INTERNAL_SERVER_ERROR"
      : "INVALID_REQUEST";
  const message = trustedError
    ? err.message
    : status >= 500
      ? "An unexpected error occurred"
      : status === 413
        ? "Request body is too large"
        : "Invalid request";

  res.status(status).json({
    error: {
      code,
      message,
    },
  });
}

module.exports = { notFound, errorHandler };
