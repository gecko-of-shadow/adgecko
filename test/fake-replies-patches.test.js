// The held switch-on of the fake replies (docs/proposals/stand-ins.md, Part A)
// is kept as two patches: docs/proposals/gate-fake-replies.patch (the frozen
// scripts/release-gate.sh, owner decision 26) and
// docs/proposals/fake-replies-wiring.patch (manifest, registry, flag, tests
// only, decisions 27 to 29). A patch that no longer applies is of no use on
// the day of the decision, so this test asks git whether each one still
// applies to the checkout. It changes no file (git apply --check). The third
// patch, docs/proposals/fake-replies-docs.patch (documents and the codebase
// map), is not checked: every edit of a document would fail this test.
// Delete this test in the change that applies the patches.
function assert(c, l) { if (!c) throw new Error(l); }
const ROOT = new URL("../", import.meta.url);
const PATCHES = ["docs/proposals/gate-fake-replies.patch", "docs/proposals/fake-replies-wiring.patch"];

function git(args) {
  try {
    const out = new Deno.Command("git", { args, cwd: ROOT, stdout: "piped", stderr: "piped" }).outputSync();
    return { code: out.code, text: new TextDecoder().decode(out.stdout) + new TextDecoder().decode(out.stderr) };
  } catch {
    return null; // no git on the path
  }
}
const inside = git(["rev-parse", "--is-inside-work-tree"]);
const haveGit = !!inside && inside.code === 0 && inside.text.trim().startsWith("true");

Deno.test({
  name: "fake-replies patches: the gate patch and the wiring patch still apply to this checkout",
  ignore: !haveGit, // a source copy without git (a zip) cannot ask
  fn: () => {
    for (const p of PATCHES) {
      const r = git(["apply", "--check", p]);
      assert(r && r.code === 0, p + " does not apply: " + (r ? r.text.slice(0, 600) : "git failed"));
    }
  },
});

Deno.test("fake-replies patches: the held state (no manifest entry, no registry entry, the gate unchanged)", () => {
  const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
  const manifest = JSON.parse(read("manifest.json"));
  assert(!manifest.content_scripts.some((c) => c.js.includes("src/guards/fake-replies.js")), "the manifest loads the script: apply both patches and delete this test");
  assert(!read("src/settings/features.js").includes("fakeReplies"), "the registry has the feature");
  assert(!read("scripts/release-gate.sh").includes("fake-replies"), "the gate names the script");
  const gate = read(PATCHES[0]);
  const wiring = read(PATCHES[1]);
  assert(/^diff --git a\/scripts\/release-gate\.sh /m.test(gate) && (gate.match(/^diff --git /gm) || []).length === 1, "the gate patch changes only the gate");
  assert(!/^diff --git a\/scripts\/release-gate\.sh /m.test(wiring), "the wiring patch does not change the gate");
  for (const f of ["manifest.json", "src/settings/features.js", "src/settings/flags.js", "test/fake-replies-wiring.test.js"]) {
    assert(wiring.includes("diff --git a/" + f + " "), "the wiring patch changes " + f);
  }
  assert(!/^diff --git a\/(docs|\.planning)\//m.test(wiring), "the wiring patch changes no document (documents go to fake-replies-docs.patch)");
});
