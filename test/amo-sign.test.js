// Signing of the Firefox build at addons.mozilla.org (docs/firefox.md section 8):
// scripts/amo-sign.py against a fake API (test/fixtures/fake-amo.py, which
// runs the script in a few scenarios and reports what its server saw), and
// the rules of .github/workflows/firefox-sign.yml.
import workflow from "../.github/workflows/firefox-sign.yml" with { type: "text" };
import overlay from "../firefox/manifest.overlay.json" with { type: "json" };

function assert(c, l) { if (!c) throw new Error(l || "assertion failed"); }
const ROOT = new URL("..", import.meta.url);

async function fakeAmo() {
  const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
  for (const [bin, ...pre] of bins) {
    try {
      const res = await new Deno.Command(bin, { args: [...pre, "-I", "test/fixtures/fake-amo.py"], cwd: ROOT, env: { PYTHONDONTWRITEBYTECODE: "1" } }).output();
      const text = new TextDecoder().decode(res.stdout);
      assert(res.code === 0, "fake-amo.py failed: " + new TextDecoder().decode(res.stderr).slice(-2000));
      return JSON.parse(text);
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) continue;
      throw e;
    }
  }
  throw new Error("no Python 3 found");
}

const R = await fakeAmo();
const calls = (s) => R[s].requests.map((q) => q.method + " " + q.path);

Deno.test("amo-sign: a new version is uploaded, validated, created with the notes, gets its source, is signed and downloaded", () => {
  const r = R.new;
  assert(r.code === 0, r.stderr);
  const v = `/api/v5/addons/addon/${R.guid}/versions/`;
  const want = ["GET " + v + R.version + "/", "POST /api/v5/addons/upload/", "GET /api/v5/addons/upload/u1/", "GET /api/v5/addons/upload/u1/", `PUT /api/v5/addons/addon/${R.guid}/`, "PATCH " + v + "7/", "GET " + v + "7/", "GET " + v + "7/", "GET /files/redirect", "GET /files/signed.xpi"];
  assert(JSON.stringify(calls("new")) === JSON.stringify(want), calls("new").join("\n"));
  const [, upload, , , put, patch] = r.requests;
  assert(upload.form.channel.text === "unlisted" && upload.form.upload.filename.endsWith(".zip") && upload.form.upload.sha256 === r.xpi_sha256, "upload: the build, unlisted");
  assert(put.json.version.upload === "u1" && put.json.version.approval_notes === "Notes for the reviewer.\n" && Object.keys(put.json).length === 1, "PUT: " + JSON.stringify(put.json));
  assert(patch.form.source.sha256 === r.source_sha256 && Object.keys(patch.form).length === 1, "PATCH: the source archive only");
  assert(r.wrote && r.out_sha256 === r.signed_sha256, "the signed file is written as downloaded");
  assert(/5 signature files added/.test(r.stdout), r.stdout);
});

Deno.test("amo-sign: every API request carries a valid short HS256 token; the token never follows a redirect to another host", () => {
  const all = ["new", "exists", "invalid", "tampered", "rejected"].flatMap((s) => R[s].requests);
  const api = all.filter((q) => q.host.startsWith("127.0.0.1"));
  assert(api.length > 20 && api.every((q) => q.token.present && q.token.valid && q.token.alg === "HS256" && q.token.iss === R.issuer && q.token.lifetime > 0 && q.token.lifetime <= 300), "tokens");
  assert(new Set(api.map((q) => q.token.jti)).size === api.length, "a new jti for each request");
  const moved = all.filter((q) => q.host.startsWith("localhost"));
  assert(moved.length === 3 && moved.every((q) => !q.token.present), "no token on the other host");
});

Deno.test("amo-sign: neither the secret nor a token appears in the output", () => {
  for (const s of ["new", "exists", "invalid", "tampered", "rejected", "amended", "otherversion", "nokey", "plainhttp", "padded", "inner"]) {
    const out = R[s].stdout + R[s].stderr;
    assert(!out.includes(R.secret) && !/eyJ[\w-]+\.[\w-]+\./.test(out), s + ": " + out);
  }
});

Deno.test("amo-sign: a version that exists already is not uploaded again; the script waits for it and downloads it", () => {
  const r = R.exists;
  assert(r.code === 0 && r.wrote, r.stderr);
  assert(!calls("exists").some((c) => /^(POST|PUT|PATCH) /.test(c)), calls("exists").join("\n"));
});

Deno.test("amo-sign: a failed validation, a refused signature or a changed file stops with exit 1 and writes nothing", () => {
  assert(R.invalid.code === 1 && /validation failed:\n- The bad thing \(bg\.js\)/.test(R.invalid.stderr) && !R.invalid.wrote, R.invalid.stderr);
  assert(!calls("invalid").some((c) => c.startsWith("PUT ")), "no version from an invalid upload");
  assert(R.rejected.code === 1 && /did not sign/.test(R.rejected.stderr) && !R.rejected.wrote, R.rejected.stderr);
  assert(R.tampered.code === 1 && /changed bg\.js/.test(R.tampered.stderr) && !R.tampered.wrote, R.tampered.stderr);
  assert(R.nokey.code === 1 && /AMO_JWT_SECRET must be set/.test(R.nokey.stderr) && R.nokey.requests.length === 0, R.nokey.stderr);
  assert(R.plainhttp.code === 1 && /must use https/.test(R.plainhttp.stderr) && R.plainhttp.requests.length === 0, R.plainhttp.stderr);
});

Deno.test("amo-sign: Mozilla may rewrite manifest.json; the change is printed, another add-on id or version is refused", () => {
  const r = R.amended;
  assert(r.code === 0 && r.wrote && r.out_sha256 === r.signed_sha256, r.stderr);
  assert(/Mozilla changed manifest\.json: browser_specific_settings\.gecko\.x_signed_by: added "fake-amo"/.test(r.stdout), r.stdout);
  assert(!/Mozilla changed manifest\.json/.test(R.new.stdout), "an unchanged manifest prints no change");
  assert(r.updates.code === 0 && r.updates.json.addons[R.guid].updates[0].update_hash === "sha256:" + r.out_sha256, "updates reads the rewritten manifest: " + r.updates.stderr);
  const o = R.otherversion;
  assert(o.code === 1 && /another add-on id or version/.test(o.stderr) && !o.wrote, o.stderr);
});

Deno.test("amo-sign: spaces and line breaks around the pasted key are ignored; one inside it stops the run before any request", () => {
  const r = R.padded;
  assert(r.code === 0 && r.wrote, r.stderr);
  const api = r.requests.filter((q) => q.host.startsWith("127.0.0.1"));
  assert(api.length > 5 && api.every((q) => q.token.valid && q.token.iss === R.issuer), "tokens made from the trimmed key");
  assert(R.inner.code === 1 && /AMO_JWT_ISSUER has a space or line break inside it/.test(R.inner.stderr) && R.inner.requests.length === 0, R.inner.stderr);
  for (const s of ["padded", "inner"]) assert(!(R[s].stdout + R[s].stderr).includes(R.secret), s + ": secret printed");
});

Deno.test("amo-sign updates: the update manifest names the signed file, its SHA-256 and the minimum Firefox", () => {
  const u = R.new.updates;
  assert(u.code === 0, u.stderr);
  const e = u.json.addons[R.guid].updates;
  assert(e.length === 1 && e[0].version === R.version && e[0].update_link.startsWith("https://"), JSON.stringify(e));
  assert(e[0].update_hash === "sha256:" + R.new.out_sha256 && e[0].applications.gecko.strict_min_version === "148.0", JSON.stringify(e));
});

Deno.test("firefox build: updates come from the update manifest of the latest release on GitHub", () => {
  const url = overlay.set.browser_specific_settings.gecko.update_url;
  assert(url === "https://github.com/gecko-of-shadow/adgecko/releases/latest/download/adgecko-firefox-updates.json", url);
  assert(/--out "\$RUNNER_TEMP\/adgecko-firefox-updates\.json"/.test(workflow) && /"\$RUNNER_TEMP\/adgecko-firefox-updates\.json"\n/.test(workflow), "the workflow attaches the file the URL names");
});

Deno.test("firefox-sign workflow: main only, pinned actions, the key in the signing step only, no expression inside run", () => {
  const on = workflow.split(/\npermissions:/)[0];
  assert(/\n {2}workflow_dispatch:/.test(on) && /\n {2}workflow_run:\n {4}workflows: \[release\]\n {4}types: \[completed\]/.test(on) && !/pull_request|push:|schedule:/.test(on), "triggers");
  assert(/\npermissions: \{\}\n/.test(workflow) && /permissions:\n {6}contents: write\n/.test(workflow), "permissions");
  assert(/if: github\.ref == 'refs\/heads\/main' && \(github\.event_name == 'workflow_dispatch' \|\| \(github\.event\.workflow_run\.conclusion == 'success' && github\.event\.workflow_run\.head_branch == 'main'\)\)/.test(workflow), "main only");
  const uses = [...workflow.matchAll(/^\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
  assert(uses.length === 2 && uses.every((u) => /^(actions\/checkout|denoland\/setup-deno)@[0-9a-f]{40}$/.test(u)), "actions: " + uses.join());
  assert(/persist-credentials: false/.test(workflow), "persist-credentials");
  const runners = [...workflow.matchAll(/^\s*runs-on:\s*(\S+)/gm)].map((m) => m[1]);
  assert(runners.length === 1 && runners[0] === "ubuntu-24.04", "runner");
  const steps = workflow.split(/\n(?= {6}- name:)/);
  const withKey = steps.filter((s) => /secrets\.AMO_JWT_SECRET \}\}|secrets\.AMO_JWT_ISSUER \}\}/.test(s));
  assert(withKey.length === 1 && /- name: Sign at addons\.mozilla\.org/.test(withKey[0]) && !/GH_TOKEN/.test(withKey[0]), "the key reaches the signing step only, without the GitHub token");
  assert(/run: \|\n {10}python3 -I "\$RUNNER_TEMP\/amo-sign\.py" sign/.test(withKey[0]), "the signing step runs the standard-library script only");
  // The signer is copied from the workflow's own commit before the tag is checked out.
  const pick = steps.find((st) => /- name: Pick the release/.test(st));
  assert(pick.indexOf('cp scripts/amo-sign.py "$RUNNER_TEMP/amo-sign.py"') >= 0 && pick.indexOf('cp scripts/amo-sign.py') < pick.indexOf("git checkout --quiet --detach"), "signer from main, copied before the tag checkout");
  assert(!/npm |npx |pip |curl |wget /.test(workflow), "nothing is downloaded");
  const runBlocks = [...workflow.matchAll(/run: \|?\n?([\s\S]*?)(?=\n\s*- name:|\n\s*$|$)/g)].map((m) => m[1]);
  assert(runBlocks.length >= 5, "run blocks");
  for (const b of runBlocks) assert(!b.includes("${{"), "expression inside run: " + b.slice(0, 80));
  assert(/git checkout --quiet --detach "refs\/tags\/v\$VERSION"/.test(workflow), "builds the release tag");
});
