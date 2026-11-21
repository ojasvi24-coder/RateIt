import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";

describe("csv", () => {
  it("round-trips fields with commas, quotes and line breaks", () => {
    const rows = [
      ["id", "text", "verdict"],
      ["a1", 'He said "great", then left.\nSecond line', ""],
      ["b2", "plain", "y"],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it("reads Windows line endings and skips blank lines", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n3,4\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("keeps empty cells, including a trailing one", () => {
    expect(parseCsv("a,,c\n1,2,\n")).toEqual([
      ["a", "", "c"],
      ["1", "2", ""],
    ]);
  });
});
