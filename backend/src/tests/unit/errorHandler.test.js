const { errorHandler } = require("../../middleware/errorHandler");

describe("HTTP error handler", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("logs a safe code for unexpected errors and keeps the response generic", () => {
    const logError = jest.spyOn(console, "error").mockImplementation(() => {});
    const response = {
      headersSent: false,
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const error = Object.assign(new Error("private database details"), { code: "P2021" });

    errorHandler(error, { method: "POST", path: "/api/auth/signup" }, response, jest.fn());

    expect(logError).toHaveBeenCalledWith("Unhandled request error", {
      method: "POST",
      path: "/api/auth/signup",
      code: "P2021",
    });
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred",
      },
    });
  });
});
