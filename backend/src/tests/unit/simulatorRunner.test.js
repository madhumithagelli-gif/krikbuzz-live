const { startSimulator } = require("../../services/simulatorRunner");

describe("simulator runner", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("starts immediately, prevents overlapping ticks, and waits on shutdown", async () => {
    jest.useFakeTimers();
    let finishTick;
    const simulate = jest.fn(
      () =>
        new Promise((resolve) => {
          finishTick = resolve;
        }),
    );
    const runner = startSimulator({
      enabled: true,
      intervalMs: 1000,
      simulate,
      logger: { error: jest.fn() },
    });

    expect(simulate).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(3000);
    expect(simulate).toHaveBeenCalledTimes(1);

    finishTick();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(1000);
    expect(simulate).toHaveBeenCalledTimes(2);

    const stopping = runner.stop();
    expect(simulate).toHaveBeenCalledTimes(2);
    finishTick();
    await stopping;
  });

  it("does not start when disabled", async () => {
    const simulate = jest.fn();
    const runner = startSimulator({
      enabled: false,
      intervalMs: 1000,
      simulate,
    });
    await runner.stop();
    expect(simulate).not.toHaveBeenCalled();
  });
});
