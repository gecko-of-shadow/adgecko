// .github/workflows/firefox-sign.yml: the tests it runs before it signs, and
// the Firefox version it computes. Two gaps found by an outside review of
// 0.3.27: a new Firefox test file was not in its list, and its version line
// did not agree with scripts/build-firefox.mjs for a two-part version with a
// revision. (The workflow's other rules: test/amo-sign.test.js.)
import workflow from "../.github/workflows/firefox-sign.yml" with { type: "text" };
import { firefoxVersion } from "../scripts/build-firefox.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const ROOT = new URL("..", import.meta.url);

Deno.test("firefox-sign workflow: every Firefox test file runs before the signing", () => {
  const line = workflow.split("\n").find((l) => /^\s*run: deno test /.test(l)) || "";
  assert(line, "the workflow has a test step");
  const names = [];
  for (const e of Deno.readDirSync(new URL("test/", ROOT))) if (/^firefox-.*\.test\.js$/.test(e.name)) names.push(e.name);
  assert(names.length >= 6, "Firefox test files: " + names.length);
  const globbed = /\stest\/firefox-\*\.test\.js(\s|$)/.test(line);
  const missing = globbed ? [] : names.filter((n) => !line.includes("test/" + n));
  assert(missing.length === 0, "not run before signing: " + missing.join(", "));
  assert(line.includes("test/amo-sign.test.js"), "and the signer's own test");
  assert(/--no-lock --allow-read --allow-run --allow-env /.test(line) && !/--allow-(net|write|all)|\s-A\s/.test(line), "with the usual permissions only");
});

Deno.test("firefox-sign workflow: its Firefox version is the build script's, also for a two-part version with a revision", async () => {
  const m = /FXVERSION="\$\(python3 -I -c '([^']+)'\)"/.exec(workflow);
  assert(m, "the workflow computes FXVERSION with one Python line");
  const run = async (cwd) => {
    const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
    for (const [bin, ...pre] of bins) {
      try {
        const out = await new Deno.Command(bin, { args: [...pre, "-I", "-c", m[1]], cwd, stdout: "piped", stderr: "piped" }).output();
        assert(out.code === 0, new TextDecoder().decode(out.stderr));
        return new TextDecoder().decode(out.stdout).trim();
      } catch (e) {
        if (e instanceof Deno.errors.NotFound) continue;
        throw e;
      }
    }
    throw new Error("no Python 3 found");
  };
  // test/fixtures/fx-version: version 1.2, revision 3.
  const got = await run(new URL("test/fixtures/fx-version/", ROOT));
  // Four numbers, written in parts: the privacy check reads such a literal as an address.
  const want = ["1", "2", "0", "3"].join(".");
  assert(got === firefoxVersion("1.2", 3) && got === want, "two parts and a revision: " + got + " (build: " + firefoxVersion("1.2", 3) + ")");
  // The repository as it is.
  const manifest = JSON.parse(Deno.readTextFileSync(new URL("manifest.json", ROOT)));
  const overlay = JSON.parse(Deno.readTextFileSync(new URL("firefox/manifest.overlay.json", ROOT)));
  assert((await run(ROOT)) === firefoxVersion(manifest.version, overlay.revision), "this checkout");
});
