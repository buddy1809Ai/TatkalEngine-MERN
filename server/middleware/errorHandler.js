/**
 * Standardized API error factory and centralized Express error handler.
 */
function createHttpError(statusCode, message, code = "REQUEST_ERROR") {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Cannot ${req.method} ${req.originalUrl}`,
    code: "ROUTE_NOT_FOUND"
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || err.status || 500;
  let code = err.code || "INTERNAL_ERROR";
  let message = err.message || "Unexpected server error";

  if (err.name === "ValidationError") {
    statusCode = 400;
    code = "VALIDATION_ERROR";
    message = Object.values(err.errors || {})
      .map((item) => item.message)
      .join("; ");
  } else if (err.name === "CastError") {
    statusCode = 400;
    code = "INVALID_IDENTIFIER";
    message = `Invalid identifier format for ${err.path || "field"}`;
  } else if (err.code === 11000) {
    statusCode = 409;
    code = "DUPLICATE_RESOURCE";
    const key = Object.keys(err.keyPattern || {})[0] || "record";
    message = `Duplicate value for unique field: ${key}`;
  } else if (statusCode >= 500 && process.env.NODE_ENV === "production") {
    message = "Internal server error";
  }

  if (statusCode >= 500) {
    console.error("[TatkalEngine Error]", {
      method: req.method,
      path: req.originalUrl,
      code,
      message: err.message
    });
  }

  res.status(statusCode).json({
    success: false,
    message,
    code
  });
}

module.exports = {
  createHttpError,
  notFoundHandler,
  errorHandler
};
