import { describe, expect, it } from "vitest";
import { isUnsupportedMobileClient } from "@/server/client-version";

describe("najniższa wersja aplikacji na telefon (ADR-0047)", () => {
  it.each([
    ["avenmail-mobile/1.1.9", true],
    ["avenmail-mobile/0.9.0", true],
    ["avenmail-mobile/1.2.0", false],
    ["avenmail-mobile/1.2.0-dev.4", false],
    ["avenmail-mobile/1.10.0", false],
    ["avenmail-mobile/2.0.0", false],
    ["avenmail-mobile/nowa", true],
    ["avenmail-mobile", true],
    ["timotime-mobile/0.1.0", false],
    [null, false],
  ])("przy 1.2.0 klient %s: za stary %s", (client, expected) => {
    expect(isUnsupportedMobileClient(client, "1.2.0")).toBe(expected);
  });

  it("bez ustawionej wersji nic nie blokuje, a literówka w ustawieniu jest błędem", () => {
    expect(isUnsupportedMobileClient("avenmail-mobile/0.0.1", "")).toBe(false);
    expect(() => isUnsupportedMobileClient("avenmail-mobile/0.0.1", "1,2")).toThrow(/AVEN_MOBILE_MIN_VERSION/);
  });
});
