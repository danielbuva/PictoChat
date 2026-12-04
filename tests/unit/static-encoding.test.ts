import { expect, it } from "vitest";
import { staticEncodings } from "../../shared/src/staticEncoding";

it.each([
  { accept: "gzip, br", encodings: ["br", "gzip", undefined] },
  { accept: "GZIP;q=0.8, br;q=0.2", encodings: ["gzip", "br", undefined] },
  { accept: "x-gzip, identity;q=0", encodings: ["gzip"] },
  { accept: "gzip;q=0, X-GZIP;q=0.8, br;q=0.2", encodings: ["gzip", "br", undefined] },
  { accept: "*;q=0.8, br;q=0", encodings: ["gzip", undefined] },
  { accept: "gzip;q=0, *;q=0, br;q=0.4", encodings: ["br"] },
  { accept: "br;q=bogus, gzip", encodings: ["gzip", undefined] },
  { accept: "br;q=0.4, gzip;q=0.5, identity;q=0.6", encodings: [undefined] },
  { accept: "br;q=0, gzip;q=0", encodings: [undefined] },
  { accept: "", encodings: [undefined] },
  { accept: undefined, encodings: [undefined] },
])("orders the available representations for $accept", ({ accept, encodings }) => {
  expect(staticEncodings(accept).map(({ encoding }) => encoding)).toEqual(encodings);
});
