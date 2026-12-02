// The live run (scripts/chrome-live.mjs) reads two things of
// src/guards/fake-replies.js by name: the function fire(), whose frame makes
// an error a "page error after a fake reply", and the two markers of the
// reply table. A rename in one file only would change the error class or
// empty the table of the live run without a failed check. This test pins both.
function assert(c, l) { if (!c) throw new Error(l); }
const read = (rel) => Deno.readTextFileSync(new URL(rel, import.meta.url));
const src = read("../src/guards/fake-replies.js");
const live = read("../scripts/chrome-live.mjs");
const START = "/*FAKE-REPLY-TABLE-START*/";
const END = "/*FAKE-REPLY-TABLE-END*/";

Deno.test("fake-replies live pin: the script names its event dispatch fire, and the live run tests that frame name", () => {
  assert(src.includes("const fire = ("), "src/guards/fake-replies.js has no \"const fire = (\": the live run finds no fire() frame");
  assert(live.includes('f.functionName === "fire"'), "scripts/chrome-live.mjs does not test f.functionName === \"fire\"");
});

Deno.test("fake-replies live pin: the script and the live run use the same table markers", () => {
  assert(src.split(START).length === 2 && src.split(END).length === 2, "src/guards/fake-replies.js does not have one pair of table markers");
  assert(src.indexOf(START) < src.indexOf(END), "the table markers of src/guards/fake-replies.js are in the wrong order");
  assert(live.includes(JSON.stringify(START)), "scripts/chrome-live.mjs does not name the start marker " + START);
  assert(live.includes(JSON.stringify(END)), "scripts/chrome-live.mjs does not name the end marker " + END);
});
