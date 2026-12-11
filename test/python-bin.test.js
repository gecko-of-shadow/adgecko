// Windows parity of the test suite. On Windows 11 the name "python3" is a
// Microsoft Store stub that starts no Python, so a test that starts Python
// takes the command from test/fixtures/python-bin.mjs (py -3, python,
// python3 there; python3, python elsewhere), never the bare name. And a test
// file must load when bash is not on PATH: its pure-Deno tests still run.
import { PYTHON, pythonCommand } from "./fixtures/python-bin.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const ROOT = new URL("..", import.meta.url);
const dec = new TextDecoder();

Deno.test("python helper: it finds a Python 3 that really runs", async () => {
  assert(Array.isArray(PYTHON) && PYTHON.length >= 1, "a command: " + JSON.stringify(PYTHON));
  const out = await pythonCommand(["-c", "import sys; print(sys.version_info[0])"], { stdout: "piped", stderr: "piped" }).output();
  assert(out.code === 0 && dec.decode(out.stdout).trim() === "3", "Python 3 answers");
});

Deno.test("python helper: no test file starts Python by the bare name python3", () => {
  const bad = [];
  for (const e of Deno.readDirSync(new URL("test/", ROOT))) {
    if (!e.isFile || !/\.test\.js$/.test(e.name) || e.name === "python-bin.test.js") continue;
    const text = Deno.readTextFileSync(new URL("test/" + e.name, ROOT));
    if (/Deno\.Command\(\s*["']python3?["']/.test(text)) bad.push(e.name);
  }
  assert(bad.length === 0, "use test/fixtures/python-bin.mjs in: " + bad.join(", "));
});

Deno.test("release tooling tests: the file loads and its pure-Deno tests run when bash is not on PATH", async () => {
  const out = await new Deno.Command(Deno.execPath(), {
    args: ["test", "--no-lock", "--allow-read", "--allow-run", "--allow-env", "--filter", "frozen pins", "test/release-tooling.test.js"],
    cwd: ROOT, clearEnv: true,
    env: { PATH: "", HOME: Deno.env.get("HOME") ?? "", DENO_DIR: Deno.env.get("DENO_DIR") ?? "", USERPROFILE: Deno.env.get("USERPROFILE") ?? "", LOCALAPPDATA: Deno.env.get("LOCALAPPDATA") ?? "", SYSTEMROOT: Deno.env.get("SYSTEMROOT") ?? "", NO_COLOR: "1" },
    stdout: "piped", stderr: "piped",
  }).output();
  const text = dec.decode(out.stdout) + dec.decode(out.stderr);
  assert(out.code === 0 && /ok \| [1-9]\d* passed \| 0 failed/.test(text), "without bash:\n" + text.slice(-1500));
});
