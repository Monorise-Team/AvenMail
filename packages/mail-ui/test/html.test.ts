import { describe, expect, it } from "vitest";
import { messageDocument } from "../src/index.js";

describe("bezpieczny HTML wiadomości", () => {
  it("usuwa skrypty i blokuje obrazy z internetu bez zgody", () => {
    const doc = messageDocument(
      '<p onclick="x()">Cześć</p><script>alert(1)</script><img src="https://tracker.example/p.gif">',
      {
        remoteImages: false,
      },
    );
    expect(doc).not.toContain("<script>alert");
    expect(doc).not.toContain("onclick");
    expect(doc).toContain("img-src data:;");
    expect(messageDocument("<p>x</p>", { remoteImages: true })).toContain("img-src data: https: http:;");
  });
});
