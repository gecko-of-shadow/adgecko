// The Python 3 command for tests that start Python. On Windows the name
// "python3" is often the Microsoft Store stub (it starts no Python and ends
// with an error), so "py -3" and "python" come first there. A candidate
// counts only when it runs and says it is Python 3.
// PYTHON: [bin, ...args that come first], or null when no Python 3 answers.
function find() {
  const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
  for (const [bin, ...pre] of bins) {
    try {
      const out = new Deno.Command(bin, { args: [...pre, "-c", "import sys; print(sys.version_info[0])"], stdout: "piped", stderr: "null" }).outputSync();
      if (out.code === 0 && new TextDecoder().decode(out.stdout).trim() === "3") return [bin, ...pre];
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) continue;
      throw e;
    }
  }
  return null;
}

export const PYTHON = find();

// new Deno.Command for Python: pythonCommand(["-B", "x.py"], { cwd, ... }).
export function pythonCommand(args, options = {}) {
  if (!PYTHON) throw new Error("no Python 3 found (tried py -3, python, python3)");
  return new Deno.Command(PYTHON[0], Object.assign({}, options, { args: [...PYTHON.slice(1), ...args] }));
}
