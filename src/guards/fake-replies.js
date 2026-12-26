// Feature "fakeReplies" (Part A of docs/proposals/stand-ins.md).
// All behaviour in Chrome is UNVERIFIED on the owner's PC.
// Owner decisions 26 to 29 of 2026-12-01. Default (decision 27): on, with
// the stage A1 table only. Not a
// page guard: Fix this site leaves it on (decision 28). MAIN world,
// document_start, all frames, plus about:blank / srcdoc / blob: frames of
// ordinary sites (the guards entry of the manifest; never on Twitch, YouTube
// or Kick).
// The idea of the uBlock Origin scriptlets no-xhr-if and no-fetch-if; no code
// of uBlock Origin is copied. Plan: docs/proposals/stand-ins.md, Part A.
// On a page whose host (or a parent domain) is in the reply table, a page
// XMLHttpRequest or fetch call to a listed request host (or a subdomain of
// it) gets a fake reply in the page: status 200, empty body (owner decision
// 29). The call never reaches the network. Every listed request host is
// whole-host blocked by the packed "general" ruleset anyway
// (scripts/build-fake-replies.mjs checks that), so a fake reply never adds a
// block: it only stops page code from retrying a blocked call in a loop.
// This holds for the packed rules. A list exception that comes with a later
// list refresh is not followed until the next release; "Allow this site"
// turns the fake replies off. A request host on the user's "Allow this
// domain" list gets no fake reply (flags.js sends the list as "fakeSkip").
// Scope: only XMLHttpRequest and fetch of the page, after this script ran.
// Script tags, images, media, frames, beacons and workers are not answered;
// the DNR block stops them as before. A synchronous XMLHttpRequest is not
// answered either (it goes to the native call). Not answered, too: an address
// whose host ends with a dot, and a request object of another frame. Known
// limits of a faked XMLHttpRequest: no events on xhr.upload; setRequestHeader
// after send() does not throw; responseText does not throw for a
// responseType that has no text.
// No table entry for the page: the script stops at once. It installs no
// wrapper, asks for no flag port and adds no listener.
// Switch: flag "fakeReplies" from src/settings/flags.js over the private port,
// read at call time. Off until the port says on (as the pop-up guard): before
// the flag arrives, calls go to the network and the DNR block stops them.
// flags.js sends true only when fakeReplies and the network feature both
// resolve true for the page ("Allow this site" and the general switch give
// false), and never in a frame under a stream site (packed rule 1 allows
// every request there). The flag stays as it is when the extension is
// switched off or removed: the open page keeps its fake replies until a
// reload.
// Fail-open: an internal error calls the native function, and the DNR block
// stops the request. The script counts nothing, stores nothing and sends
// nothing (no toolbar-dot ping).
// The page shares this JavaScript world, so the built-ins and getters are
// captured when this file runs, before any page script. Faked requests are
// kept in a WeakMap; no property is added to a page object.
// The table block is generated: scripts/build-fake-replies.mjs from
// scripts/fake-reply-sources.json. Do not edit it by hand.
// Wrapped in one function so the page sees no globals from this file (L-18).
(() => {
"use strict"; // the page cannot read this file's functions and objects off the call stack
const TABLE = /*FAKE-REPLY-TABLE-START*/{"cnn.com":["cdn-media.brightline.tv","events.brightline.tv","services.brightline.tv"],"discoveryplus.com":["cdn-media.brightline.tv","events.brightline.tv","services.brightline.tv"],"hbomax.com":["cdn-media.brightline.tv","events.brightline.tv","services.brightline.tv"]}/*FAKE-REPLY-TABLE-END*/;
const apply = Reflect.apply;
const StringFn = String;
const sSlice = String.prototype.slice;
const sIndexOf = String.prototype.indexOf;
const sLower = String.prototype.toLowerCase;
const objectKeys = Object.keys;
const objectCreate = Object.create;
const getDesc = Object.getOwnPropertyDescriptor;
const defineProp = Object.defineProperty;
const isProtoOf = Object.prototype.isPrototypeOf;
const URLTop = typeof URL === "function" ? URL : null;

function installFakeReplies(target) {
  // Prototype-free lookup: page domain -> request hosts.
  const PAGES = objectCreate(null);
  const keys = objectKeys(TABLE);
  for (let i = 0; i < keys.length; i++) {
    const list = TABLE[keys[i]];
    if (Array.isArray(list)) PAGES[keys[i]] = list.slice();
  }
  const lower = (s) => apply(sLower, s, []);
  const noDot = (h) => (h.length > 1 && h[h.length - 1] === "." ? apply(sSlice, h, [0, -1]) : h);
  const under = (h, d) => h === d || (h.length > d.length && apply(sSlice, h, [h.length - d.length - 1]) === "." + d);

  // The request hosts for a page host: the entries of the host and of each
  // parent domain, together. null when there is none.
  function hostsFor(host) {
    let key = noDot(lower(StringFn(host || "")));
    if (!key) return null;
    const out = [];
    for (;;) {
      const list = PAGES[key];
      if (list) {
        for (let i = 0; i < list.length; i++) {
          let seen = false;
          for (let j = 0; j < out.length; j++) if (out[j] === list[i]) seen = true;
          if (!seen) out[out.length] = list[i];
        }
      }
      const dot = apply(sIndexOf, key, ["."]);
      if (dot < 0) break;
      key = apply(sSlice, key, [dot + 1]);
    }
    return out.length ? out : null;
  }

  // A listed host or a subdomain of it. "xbrightline.tv" is not under
  // "brightline.tv".
  function matchHost(host, hosts) {
    if (!host || !hosts) return false;
    for (let i = 0; i < hosts.length; i++) if (under(host, hosts[i])) return true;
    return false;
  }

  target.TABLE = TABLE;
  target.hostsFor = hostsFor;
  target.matchHost = matchHost;

  // env: { window, document, location, flagOn() }. Captures what it needs
  // from env.window now. Returns true when the wrappers are installed.
  target.install = function install(env) {
    const W = env.window;
    const pick = (k) => {
      try {
        const v = W[k];
        return v === undefined ? globalThis[k] : v;
      } catch {
        return undefined;
      }
    };
    const flagOn = env.flagOn || (() => false);
    // Request hosts that the user allowed ("Never block"): the user's
    // allow rule lifts the network block for them, so they get no fake reply.
    const skipHosts = env.skipHosts || (() => null);
    // A handler or an options object with no prototype: page code cannot add
    // traps or options through Object.prototype.
    const bare = (o) => {
      const out = objectCreate(null);
      const ks = objectKeys(o);
      for (let i = 0; i < ks.length; i++) out[ks[i]] = o[ks[i]];
      return out;
    };
    const trap = (fn) => bare({ apply: fn });
    const URLCtor = pick("URL");
    const ProxyCtor = pick("Proxy");
    const PromiseCtor = pick("Promise");
    const ResponseCtor = pick("Response");
    const RequestCtor = pick("Request");
    const AbortSignalCtor = pick("AbortSignal");
    const EventCtor = pick("Event");
    const ProgressCtor = pick("ProgressEvent");
    const EventTargetCtor = pick("EventTarget");
    const WeakMapCtor = pick("WeakMap");
    const NodeCtor = pick("Node");
    const ArrayBufferCtor = pick("ArrayBuffer");
    const BlobCtor = pick("Blob");
    const setTimeoutFn = pick("setTimeout");
    if (typeof URLCtor !== "function" || typeof ProxyCtor !== "function" ||
      typeof WeakMapCtor !== "function" || typeof setTimeoutFn !== "function") return false;
    const getter = (C, k) => {
      try {
        const d = C && C.prototype && getDesc(C.prototype, k);
        return d && typeof d.get === "function" ? d.get : null;
      } catch {
        return null;
      }
    };
    const urlProtocol = getter(URLCtor, "protocol");
    const urlHostname = getter(URLCtor, "hostname");
    const urlHref = getter(URLCtor, "href");
    const urlOrigin = getter(URLCtor, "origin");
    const requestUrl = getter(RequestCtor, "url");
    const requestSignal = getter(RequestCtor, "signal");
    const signalAborted = getter(AbortSignalCtor, "aborted");
    const baseURIGet = getter(NodeCtor, "baseURI");
    const promiseResolve = PromiseCtor && PromiseCtor.resolve;
    const dispatch = EventTargetCtor && EventTargetCtor.prototype && EventTargetCtor.prototype.dispatchEvent;
    const wmGet = WeakMapCtor.prototype.get;
    const wmSet = WeakMapCtor.prototype.set;
    const wmDelete = WeakMapCtor.prototype.delete;
    const hosts = env.hosts;
    let startHref = "";
    try {
      startHref = StringFn(env.location.href || "");
    } catch {
      startHref = "";
    }

    // The document base URL: fetch and XMLHttpRequest resolve a relative
    // address against it (in a blank frame it is the creator page).
    const baseOf = () => {
      try {
        const b = baseURIGet ? apply(baseURIGet, env.document, []) : env.document.baseURI;
        if (typeof b === "string" && b) return b;
      } catch {
        // fall back
      }
      return startHref;
    };
    // The address of a fetch or open() input as the native call reads it: a
    // string as it is; a Request (fetch only) through its url getter; any
    // other value converted to text once, as the native call converts it.
    // Returns { text, converted }. converted: the caller passes the text to
    // the native call in place of the value, so that the checked address and
    // the used address are the same text (a value with its own toString
    // could give two different texts).
    const urlText = (input, allowRequest) => {
      if (typeof input === "string") return { text: input, converted: false };
      if (allowRequest && requestUrl && input !== null && typeof input === "object") {
        try {
          return { text: apply(requestUrl, input, []), converted: false };
        } catch {
          // not a Request
        }
      }
      return { text: `${input}`, converted: true };
    };
    // { host, href } of an http(s) address, else null.
    const parse = (text) => {
      const u = new URLCtor(text, baseOf());
      const protocol = urlProtocol ? apply(urlProtocol, u, []) : u.protocol;
      if (protocol !== "http:" && protocol !== "https:") return null;
      // responseURL leaves out the fragment, as the native one does.
      const href = StringFn(urlHref ? apply(urlHref, u, []) : u.href);
      const hash = apply(sIndexOf, href, ["#"]);
      // The host as the address has it. A host with a trailing dot is not
      // listed: that the network block also stops that form is not proven.
      return { host: lower(StringFn(urlHostname ? apply(urlHostname, u, []) : u.hostname)), href: hash < 0 ? href : apply(sSlice, href, [0, hash]), origin: StringFn(urlOrigin ? apply(urlOrigin, u, []) : u.origin) };
    };
    const skipped = (host) => {
      const skip = skipHosts();
      return !!skip && matchHost(host, skip);
    };
    const listed = (p) => !!p && matchHost(p.host, hosts) && !skipped(p.host);
    // true when the fetch call has an AbortSignal that is aborted (init.signal,
    // else the signal of a Request input), or a signal that cannot be read.
    // The native fetch then rejects with AbortError and sends nothing.
    const abortedSignal = (args) => {
      const isAborted = (sig) => {
        if (sig === undefined || sig === null) return false;
        if (!signalAborted) return true;
        return apply(signalAborted, sig, []) === true;
      };
      const init = args.length > 1 ? args[1] : undefined;
      if (init !== undefined && init !== null && (typeof init === "object" || typeof init === "function")) {
        const sig = init.signal;
        if (sig !== undefined) return isAborted(sig);
      }
      const input = args.length ? args[0] : undefined;
      if (requestSignal && input !== null && typeof input === "object") {
        let sig = null;
        try {
          sig = apply(requestSignal, input, []);
        } catch {
          return false; // not a Request
        }
        return isAborted(sig);
      }
      return false;
    };

    let installed = false;

    // ---------- fetch ----------
    const nativeFetch = pick("fetch");
    if (typeof nativeFetch === "function" && typeof ResponseCtor === "function" && typeof promiseResolve === "function") {
      try {
        let pageOrigin = "";
        try {
          pageOrigin = StringFn(W.origin || "");
        } catch {
          pageOrigin = "";
        }
        W.fetch = new ProxyCtor(nativeFetch, trap((fn, self, args) => {
          let reply = null;
          let call = args;
          try {
            if (args.length) {
              const t = urlText(args[0], true);
              if (t.converted) {
                // The native call gets the checked text, not the value.
                call = [t.text];
                for (let i = 1; i < args.length; i++) call[i] = args[i];
              }
              const p = parse(t.text);
              if (flagOn() === true && listed(p) && !abortedSignal(args)) {
                const res = new ResponseCtor(null, bare({ status: 200, statusText: "OK" }));
                try {
                  // As a network reply: the request address, and "cors" for
                  // another origin. The Response is this script's own object.
                  defineProp(res, "url", bare({ value: p.href, configurable: true, enumerable: false }));
                  defineProp(res, "type", bare({ value: p.origin === pageOrigin ? "basic" : "cors", configurable: true, enumerable: false }));
                } catch {
                  // the reply keeps the default values
                }
                reply = apply(promiseResolve, PromiseCtor, [res]);
              }
            }
          } catch {
            reply = null;
            call = args;
          }
          if (reply) return reply;
          return apply(fn, self, call);
        }));
        installed = true;
      } catch {
        // fetch stays native
      }
    }

    // ---------- XMLHttpRequest ----------
    const XHR = pick("XMLHttpRequest");
    const proto = XHR && XHR.prototype;
    if (!proto || typeof proto.open !== "function" || typeof proto.send !== "function") return installed;
    const opened = new WeakMapCtor(); // request -> { host, href, async } of its last open()
    // request -> the fake state of its last send(): { phase }. phase "wait"
    // (timer set), "headers" (readyState 2), "done" (readyState 4),
    // "aborting" (abort events, readyState 4) or "aborted" (readyState 0).
    // The native object stays OPENED without a send flag all the time.
    const state = new WeakMapCtor();
    const forget = (x) => {
      apply(wmDelete, opened, [x]);
      apply(wmDelete, state, [x]);
    };
    const stateOf = (x) => {
      try {
        return apply(wmGet, state, [x]);
      } catch {
        return undefined;
      }
    };
    const fire = (x, type) => {
      try {
        let ev;
        if (type !== "readystatechange" && typeof ProgressCtor === "function") ev = new ProgressCtor(type, bare({ lengthComputable: false, loaded: 0, total: 0 }));
        else ev = new EventCtor(type);
        if (dispatch) apply(dispatch, x, [ev]);
      } catch {
        // the next event still goes
      }
    };
    // Fires the event while the request is still in the state s with this
    // phase (a handler can call open() or abort()). Returns false when that
    // changed before or during the event.
    const fireIn = (x, s, phase, type) => {
      if (stateOf(x) !== s || s.phase !== phase) return false;
      fire(x, type);
      return stateOf(x) === s && s.phase === phase;
    };
    // The order of the XMLHttpRequest standard for an empty body (UNVERIFIED
    // in Chrome): readystatechange (2), progress,
    // readystatechange (4), load, loadend.
    const finish = (x, s) => {
      if (stateOf(x) !== s || s.phase !== "wait") return; // aborted or opened again
      s.phase = "headers";
      if (!fireIn(x, s, "headers", "readystatechange")) return;
      if (!fireIn(x, s, "headers", "progress")) return;
      s.phase = "done";
      if (!fireIn(x, s, "done", "readystatechange")) return;
      if (!fireIn(x, s, "done", "load")) return;
      fireIn(x, s, "done", "loadend");
    };
    const phaseOf = (x) => {
      const s = stateOf(x);
      return s ? s.phase : "";
    };
    const DOMExceptionCtor = pick("DOMException");
    const responseTypeGet = (() => {
      try {
        const d = getDesc(proto, "responseType");
        return d && typeof d.get === "function" ? d.get : null;
      } catch {
        return null;
      }
    })();
    // The same object at each read, as the native getter gives it.
    const emptyResponse = (x) => {
      const t = responseTypeGet ? apply(responseTypeGet, x, []) : x.responseType;
      if (t === "" || t === "text") return "";
      const s = stateOf(x);
      if (s && s.respType === t) return s.resp;
      let v = null; // "json" and "document" with an empty body
      if (t === "arraybuffer" && typeof ArrayBufferCtor === "function") v = new ArrayBufferCtor(0);
      else if (t === "blob" && typeof BlobCtor === "function") v = new BlobCtor();
      if (s) {
        s.respType = t;
        s.resp = v;
      }
      return v;
    };
    const SHOWN = objectCreate(null);
    SHOWN.headers = true;
    SHOWN.done = true;
    const READY = objectCreate(null);
    READY.headers = 2;
    READY.done = 4;
    READY.aborting = 4;
    READY.aborted = 0;
    const DONE = objectCreate(null);
    DONE.done = true;
    // Each value: the phases in which it is faked, and the fake value.
    const values = {
      readyState: [READY, (x) => READY[phaseOf(x)]],
      status: [SHOWN, () => 200],
      statusText: [SHOWN, () => "OK"],
      responseText: [DONE, () => ""],
      responseXML: [DONE, () => null],
      response: [DONE, emptyResponse],
      responseURL: [SHOWN, (x) => {
        const o = apply(wmGet, opened, [x]);
        return o ? o.href : "";
      }],
    };
    const vkeys = objectKeys(values);
    for (let i = 0; i < vkeys.length; i++) {
      const k = vkeys[i];
      try {
        const d = getDesc(proto, k);
        if (!d || typeof d.get !== "function" || !d.configurable) continue;
        const phases = values[k][0];
        const value = values[k][1];
        defineProp(proto, k, {
          configurable: true,
          enumerable: d.enumerable,
          set: d.set,
          get: new ProxyCtor(d.get, trap((fn, self, args) => {
            if (phases[phaseOf(self)] !== undefined) {
              try {
                return value(self);
              } catch {
                // native value
              }
            }
            return apply(fn, self, args);
          })),
        });
      } catch {
        // this getter stays native
      }
    }
    const wrapMethod = (name, faking) => {
      const native = proto[name];
      if (typeof native !== "function") return;
      try {
        proto[name] = new ProxyCtor(native, trap((fn, self, args) => {
          if (SHOWN[phaseOf(self)]) {
            try {
              return faking(self, args);
            } catch {
              // native value
            }
          }
          return apply(fn, self, args);
        }));
      } catch {
        // stays native
      }
    };
    wrapMethod("getAllResponseHeaders", () => "");
    wrapMethod("getResponseHeader", () => null);

    try {
      proto.open = new ProxyCtor(proto.open, trap((fn, self, args) => {
        // The address is converted to text once, and the native open gets
        // that text (see urlText).
        let call = args;
        let text = null;
        try {
          if (args.length > 1) {
            const t = urlText(args[1], false);
            text = t.text;
            if (t.converted) {
              call = [args[0], t.text];
              for (let i = 2; i < args.length; i++) call[i] = args[i];
            }
          }
        } catch {
          call = args;
          text = null;
        }
        // The fake phase before this open (review of 0.3.8). A faked request
        // never calls the native send, so the native object stays OPENED and
        // its open() fires no event. A real request at HEADERS_RECEIVED, DONE
        // or UNSENT (after abort()) fires readystatechange in open(); one
        // that waits (OPENED, send flag set) does not. Fired below for the
        // native one (UNVERIFIED in Chrome). Test: test/fake-replies.test.js.
        let before = "";
        try {
          before = phaseOf(self);
        } catch {
          before = "";
        }
        // The native open first: when it throws, the request keeps its state
        // (as the standard says), and so does a fake reply that waits.
        const r = apply(fn, self, call);
        try {
          forget(self);
          // async is true only when the argument is left out. With 3 or
          // more arguments the third one is a boolean (WebIDL), so
          // open(m, u, undefined) is synchronous.
          const async = args.length < 3 ? true : !!args[2];
          const p = text === null ? null : parse(text);
          if (p) apply(wmSet, opened, [self, { host: p.host, href: p.href, async }]);
        } catch {
          // send goes to the native function
        }
        // After forget(): the handler reads the native readyState (1), and a
        // send() in the handler starts the new request.
        if (before === "headers" || before === "done" || before === "aborting" || before === "aborted") fire(self, "readystatechange");
        return r;
      }));
      proto.send = new ProxyCtor(proto.send, trap((fn, self, args) => {
        let s = null;
        let again = false;
        try {
          if (apply(wmGet, state, [self]) !== undefined) again = true;
          else {
            const o = apply(wmGet, opened, [self]);
            // Only a request of this realm: its getters are the wrapped
            // ones. A request of another frame goes to the native send.
            if (o && o.async && flagOn() === true && matchHost(o.host, hosts) && !skipped(o.host) && apply(isProtoOf, proto, [self])) {
              s = { phase: "wait" };
              apply(wmSet, state, [self, s]);
              apply(setTimeoutFn, W, [() => finish(self, s), 0]);
            } else {
              // Only the first send after an open can be faked: after a
              // native send, a second send must throw as the native one does.
              apply(wmDelete, opened, [self]);
            }
          }
        } catch {
          try {
            forget(self);
          } catch {
            // nothing recorded
          }
          s = null;
          again = false;
        }
        // A second send() on a faked request: the native send throws here
        // (the state is not OPENED, or the send flag is set). The call
        // never goes to the network.
        if (again) {
          let e = null;
          try {
            e = new DOMExceptionCtor("Failed to execute 'send' on 'XMLHttpRequest': The object's state must be OPENED.", "InvalidStateError");
          } catch {
            e = null;
          }
          if (e) throw e;
          return undefined;
        }
        if (s) {
          fire(self, "loadstart");
          return undefined;
        }
        return apply(fn, self, args);
      }));
      if (typeof proto.abort === "function") {
        proto.abort = new ProxyCtor(proto.abort, trap((fn, self, args) => {
          const s = stateOf(self);
          const r = apply(fn, self, args);
          if (!s || stateOf(self) !== s) return r;
          // The order of the standard (UNVERIFIED in Chrome): while the reply
          // waits, readystatechange (readyState 4), abort and loadend, then
          // readyState 0. After the reply: readyState 0 and no event.
          if (s.phase === "wait" || s.phase === "headers") {
            s.phase = "aborting";
            if (fireIn(self, s, "aborting", "readystatechange") && fireIn(self, s, "aborting", "abort")) fireIn(self, s, "aborting", "loadend");
            if (stateOf(self) === s && s.phase === "aborting") s.phase = "aborted";
          } else if (s.phase === "done") s.phase = "aborted";
          return r;
        }));
      }
      installed = true;
    } catch {
      // XMLHttpRequest stays native
    }
    return installed;
  };

  // The page host. about:blank, srcdoc and blob: frames have no host of their
  // own: they use the inherited origin (window.origin), then the nearest
  // ancestor origin, as src/settings/flags.js does. Opaque origins give "".
  target.pageHost = function pageHost(loc, win) {
    try {
      if (loc && loc.hostname) return noDot(lower(StringFn(loc.hostname)));
      const candidates = [win && win.origin];
      if (loc && loc.ancestorOrigins && loc.ancestorOrigins.length) candidates[1] = loc.ancestorOrigins[0];
      for (let i = 0; i < candidates.length; i++) {
        const o = candidates[i];
        if (typeof o !== "string") continue;
        const head = lower(apply(sSlice, o, [0, 8]));
        if (apply(sIndexOf, head, ["http://"]) !== 0 && apply(sIndexOf, head, ["https://"]) !== 0) continue;
        if (!URLTop) return "";
        return noDot(lower(StringFn(new URLTop(o).hostname)));
      }
    } catch {
      // no host
    }
    return "";
  };
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  try {
    const api = {};
    installFakeReplies(api);
    const hosts = api.hostsFor(api.pageHost(location, window));
    if (hosts) {
      // Switch "fakeReplies" over the private flag port (src/settings/flags.js;
      // never window messages, which the page can forge). Off until told otherwise.
      let on = false;
      // The user's allowed domains (strings), sent with the flag.
      let skip = null;
      const PORT_EVENT = "gk-p1";
      let port = null;
      // Read events through MessageEvent getters captured now, before any page
      // script runs (review of M-1). Outside a browser (tests) plain property
      // reads are used.
      const applyFn = Reflect.apply;
      const hasOwn = Object.prototype.hasOwnProperty;
      const defineProp = Object.defineProperty;
      const isArray = Array.isArray;
      const meGetter = (k) => {
        const d = Object.getOwnPropertyDescriptor(MessageEvent.prototype, k);
        return d && typeof d.get === "function" ? d.get : null;
      };
      const dataGet = meGetter("data");
      const portsGet = meGetter("ports");
      const dataOf = dataGet ? (m) => applyFn(dataGet, m, []) : (m) => m && m.data;
      const portsOf = portsGet ? (e) => applyFn(portsGet, e, []) : (e) => e && e.ports;
      // Only what the browser delivers, not an event that the page made (popups.js).
      const mark = Object.getOwnPropertyDescriptor(new Event("x"), "isTrusted") || Object.getOwnPropertyDescriptor(Event.prototype, "isTrusted");
      const trusted = (m) => !mark || typeof mark.get !== "function" || applyFn(mark.get, m, []) === true;
      const flagsOf = (m) => {
        const d = trusted(m) ? dataOf(m) : null;
        return d && typeof d === "object" && applyFn(hasOwn, d, ["f"]) ? d.f : null;
      };
      const take = (event) => {
        const ps = portsOf(event);
        const p = ps && ps[0];
        if (port || !p) return;
        port = p;
        window.removeEventListener(PORT_EVENT, take, true);
        p.addEventListener("message", (m) => {
          const f = flagsOf(m);
          if (!f || typeof f !== "object" || typeof f.fakeReplies !== "boolean") return;
          // The list first: when it cannot be read, the switch goes off.
          let list = null;
          try {
            const raw = applyFn(hasOwn, f, ["fakeSkip"]) ? f.fakeSkip : null; // never one of the page
            if (isArray(raw)) {
              list = [];
              for (let i = 0; i < raw.length; i++) if (typeof raw[i] === "string" && raw[i]) defineProp(list, list.length, { __proto__: null, value: raw[i], writable: true, enumerable: true, configurable: true });
            }
          } catch {
            on = false;
            return;
          }
          skip = list && list.length ? list : null;
          on = f.fakeReplies;
        });
        p.start();
      };
      window.addEventListener(PORT_EVENT, take, true);
      window.dispatchEvent(new Event("gk-r1"));
      api.install({ window, document, location, hosts, flagOn: () => on, skipHosts: () => skip });
    }
  } catch {
    // not installed: the DNR block stays the only answer
  }
}
})();
