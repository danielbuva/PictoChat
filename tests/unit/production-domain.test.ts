import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkProductionDomain } from "../../scripts/check-production-domain.mjs";

const apex = "https://dualscreen.space";
const security = readFileSync(new URL("../../client/public/.well-known/security.txt", import.meta.url), "utf8");
const hsts = { "strict-transport-security": "max-age=31536000" };

function fixture(overrides: { security?: string; healthHsts?: string; location?: string } = {}) {
  return async (input: string, options: RequestInit) => {
    expect(options.redirect).toBe("manual");
    const url = new URL(input);
    if (url.host === "www.dualscreen.space") {
      return new Response(null, { status: 301, headers: { location: overrides.location ?? apex + url.pathname + url.search } });
    }
    expect(url.origin).toBe(apex);
    if (url.pathname === "/.well-known/security.txt") {
      return new Response(overrides.security ?? security, { headers: { ...hsts, "content-type": "text/plain; charset=utf-8" } });
    }
    expect(options.method).toBe("HEAD");
    expect(["/", "/health"]).toContain(url.pathname);
    return new Response(null, { headers: url.pathname === "/health" && overrides.healthHsts !== undefined
      ? { "strict-transport-security": overrides.healthHsts } : hsts });
  };
}

const auditDate = Date.UTC(2026, 11, 4);

it("verifies the shipped contact file and a query-preserving production edge with inert responses", async () => {
  await expect(checkProductionDomain(apex, fixture(), auditDate)).resolves.toMatchObject({ origin: apex, wwwRedirect: 301 });
});

it("rejects an expired contact, a redirect that drops its query, and incomplete apex HSTS coverage", async () => {
  await expect(checkProductionDomain(apex, fixture({ security: security.replace(/^Expires:.+$/m, "Expires: 2020-01-01T00:00:00Z") }), auditDate)).rejects.toThrow("expired");
  await expect(checkProductionDomain(apex, fixture({ location: apex + "/legal/privacy" }), auditDate)).rejects.toThrow("preserve the path and query");
  await expect(checkProductionDomain(apex, fixture({ healthHsts: "" }), auditDate)).rejects.toThrow("/health must advertise");
  await expect(checkProductionDomain("https://preview.example", fixture(), auditDate)).rejects.toThrow("requires the HTTPS apex");
});
