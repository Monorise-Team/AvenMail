import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSendQueue } from "../src/send-queue";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const sent = () => vi.fn(() => Promise.resolve(true));

describe("kolejka po „Wyślij”", () => {
  it("wysyła raz, dopiero po czasie na „Cofnij”", () => {
    const queue = createSendQueue();
    const send = sent();
    queue.add("a", 5000, send);
    vi.advanceTimersByTime(4999);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledOnce();
    expect(queue.cancel("a")).toBe(false);
  });

  it("cofnięta nie wychodzi, a pozostałe tak", async () => {
    const queue = createSendQueue();
    const [undone, other] = [sent(), sent()];
    queue.add("a", 5000, undone);
    queue.add("b", 5000, other);
    expect(queue.cancel("a")).toBe(true);
    expect(await queue.flush()).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(undone).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledOnce();
  });

  it("bez czasu na „Cofnij” wysyła od razu", () => {
    const queue = createSendQueue();
    const send = sent();
    queue.add("a", 0, send);
    expect(send).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(send).toHaveBeenCalledOnce();
  });

  it("wylogowanie czeka także na tę, która już wychodzi, i wie, że nie wyszła", async () => {
    const queue = createSendQueue();
    let finish: (ok: boolean) => void = () => undefined;
    queue.add("a", 0, () => new Promise((resolve) => (finish = resolve)));
    const flushed = queue.flush();
    finish(false);
    expect(await flushed).toBe(false);
    expect(await queue.flush()).toBe(true);
  });

  it("po zatrzymaniu nic nie wychodzi", () => {
    const queue = createSendQueue();
    const send = sent();
    queue.add("a", 5000, send);
    queue.stop();
    vi.runAllTimers();
    expect(send).not.toHaveBeenCalled();
  });
});
