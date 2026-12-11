import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The root CHANGELOG.md has one "## <version> (<date>)" heading per published version.
// A release that bumps the version without adding its entry fails here
describe("CHANGELOG.md", () => {
  it("has a heading for the current package version", () => {
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    const changelog = readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
    const headings = changelog.split("\n").filter((line) => line.startsWith("## ")).map((line) => line.slice(3).split(" ")[0]);
    expect(headings).toContain(version);
  });
});
