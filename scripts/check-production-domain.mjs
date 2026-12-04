import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const apex = "https://dualscreen.space";
const disclosurePath = "/.well-known/security.txt";
const contact = "mailto:daniel.valdecantos+pictochat@gmail.com";

export async function checkProductionDomain(origin, request = fetch, now = Date.now()) {
  assert.equal(new URL(origin).href, apex + "/", "Production verification requires the HTTPS apex");
  const get = (url, method) => request(url, { method, redirect: "manual", signal: AbortSignal.timeout(10_000) });
  const redirectPath = "/legal/privacy?check=domain&sample=a%2Fb";
  const [home, health, security, redirect] = await Promise.all([
    get(apex + "/", "HEAD"), get(apex + "/health", "HEAD"), get(apex + disclosurePath, "GET"),
    get("https://www.dualscreen.space" + redirectPath, "HEAD"),
  ]);

  for (const [path, response] of [["/", home], ["/health", health], [disclosurePath, security]]) {
    assert.equal(response.status, 200, path + " must return HTTP 200 directly");
    assert.equal(response.headers.get("strict-transport-security")?.toLowerCase().trim(), "max-age=31536000",
      path + " must advertise the one-year, apex-only HSTS policy");
  }
  assert.match(security.headers.get("content-type") ?? "", /^text\/plain\s*;\s*charset="?utf-8"?$/i);
  const fields = (await security.text()).split(/\r?\n/);
  assert(fields.includes("Contact: " + contact), "security.txt must name the published operator contact");
  assert(fields.includes("Canonical: " + apex + disclosurePath), "security.txt must identify its public HTTPS URL");
  const expires = fields.filter((line) => /^Expires:/i.test(line));
  assert.equal(expires.length, 1, "security.txt must have one expiry date");
  const timestamp = expires[0].slice(8).trim();
  assert.match(timestamp, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/, "security.txt requires an RFC 3339 expiry");
  assert(Date.parse(timestamp) > now, "security.txt has expired or contains an invalid date");
  assert([301, 308].includes(redirect.status), "www must redirect permanently");
  assert.equal(redirect.headers.get("location"), apex + redirectPath, "www must preserve the path and query at the apex");
  return { origin: apex, hsts: "max-age=31536000", securityTxtExpires: timestamp, wwwRedirect: redirect.status };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await checkProductionDomain(process.argv[2])));
  } catch (error) {
    console.error("Production domain check failed: " + error.message);
    process.exitCode = 1;
  }
}
