// The parsed filter lists of the worker, kept in a database of the extension
// (IndexedDB) and not in chrome.storage.local.
//
// Why: the lists are megabytes (about 9 MB after the first refresh), and
// chrome.storage.local holds 10 MB at most. A write there is also sent, with
// the old and the new value, to every open document where a content script of
// the extension listens to storage.onChanged (measured: docs/firefox.md,
// section 6, and CONCERNS.md). The Firefox build moved its lists in 0.3.25
// (firefox/src/platform.js has its own store); this file is the same for the
// Chrome build. Rule: nothing large in storage.local.
//
// The worker (src/general-background.js) makes one store with create(env) and
// uses it as its list store: get(names), set(name, payload), remove(names),
// present(names), each a promise, and usable(). Keys in the database:
// "listData:<list name>", the same names as the old storage.local keys.
//
// The move of what an older version stored: at each start, when
// storage.local still holds list keys (a size check, no read), each list is
// copied to the database and then removed from storage.local, one list at a
// time. A copy in storage.local wins over one in the database: only a build
// without this file writes there, so it is the newer one. A packed copy
// ("listData:z:") was never written by a released build and is only removed.
// Every call waits for the move. A move that fails is tried again at the next
// start; the lists it did not reach are downloaded again by the next refresh.
//
// When the database does not open, usable() gives false and the worker keeps
// the lists in storage.local as before.
//
// No chrome.* call here: the worker gives the storage functions (env).
// Measured in Chromium 158 with scripts/chrome-storage-probe.mjs (CHANGELOG.md,
// 0.3.29). UNVERIFIED in the owner's Chrome. Test: test/list-store.test.js.
(function (root) {
  const DB_NAME = "adgecko-lists";
  const DB_STORE = "kv";
  const PREFIX = "listData:";
  const Z_PREFIX = "listData:z:";

  // env: { indexedDB, oldNames() -> [list name], oldBytes(keys) -> number,
  //        oldGet(keys) -> { key: value }, oldRemove(keys), warn(text) }
  function create(env) {
    const state = { usable: null, moved: 0, error: null };
    const warn = (text) => { try { if (env.warn) env.warn(text); } catch { /* no console */ } };

    let dbOpen = null;
    function openDb() {
      if (dbOpen) return dbOpen;
      dbOpen = new Promise((resolve) => {
        const giveUp = (e) => {
          state.error = String((e && e.message) || e || "the database did not open");
          warn("list store: " + state.error);
          resolve(null);
        };
        try {
          const idb = env.indexedDB;
          if (!idb) return giveUp(new Error("no IndexedDB"));
          const req = idb.open(DB_NAME, 1);
          req.onupgradeneeded = () => { req.result.createObjectStore(DB_STORE); };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => giveUp(req.error);
          req.onblocked = () => giveUp(new Error("the database is blocked"));
        } catch (e) { giveUp(e); }
        return undefined;
      });
      return dbOpen;
    }

    // work(store) runs in one transaction.
    async function run(mode, work) {
      const db = await openDb();
      if (!db) throw new Error("list store: no database");
      return new Promise((resolve, reject) => {
        const t = db.transaction(DB_STORE, mode);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error || new Error("list store: the transaction failed"));
        t.onabort = () => reject(t.error || new Error("list store: the transaction was stopped"));
        work(t.objectStore(DB_STORE));
      });
    }
    const put = (items) => run("readwrite", (s) => { for (const [k, v] of Object.entries(items)) s.put(v, k); });

    async function moveOld() {
      const names = Array.from(new Set(env.oldNames() || []));
      const keys = [].concat(...names.map((n) => [PREFIX + n, Z_PREFIX + n]));
      if (!keys.length || !((await env.oldBytes(keys)) > 0)) return;
      for (const n of names) {
        const key = PREFIX + n;
        const old = (await env.oldGet([key]))[key];
        if (old && typeof old === "object") {
          await put({ [key]: old });
          state.moved++;
        }
        // The copy is in the database (the transaction completed): now the old keys go.
        await env.oldRemove([key, Z_PREFIX + n]);
      }
    }

    // One start: open the database, then move. The answer is "usable".
    let ready = null;
    function start() {
      if (!ready) {
        ready = openDb().then(async (db) => {
          if (!db) { state.usable = false; return false; }
          state.usable = true;
          try {
            await moveOld();
          } catch (e) {
            state.error = "move: " + String((e && e.message) || e);
            warn("list store: " + state.error);
          }
          return true;
        });
      }
      return ready;
    }

    return {
      usable: start,
      status: () => Object.assign({}, state),
      async get(names) {
        await start();
        const out = {};
        await run("readonly", (s) => {
          for (const n of names) {
            const r = s.get(PREFIX + n);
            r.onsuccess = () => { if (r.result && typeof r.result === "object") out[n] = r.result; };
          }
        });
        return out;
      },
      async set(name, payload) {
        await start();
        await put({ [PREFIX + name]: payload });
      },
      async remove(names) {
        await start();
        await run("readwrite", (s) => { for (const n of names) s.delete(PREFIX + n); });
      },
      // The names that have a payload (the payloads are not read).
      async present(names) {
        await start();
        const out = [];
        await run("readonly", (s) => {
          for (const n of names) {
            const r = s.getKey(PREFIX + n);
            r.onsuccess = () => { if (r.result !== undefined) out.push(n); };
          }
        });
        return names.filter((n) => out.includes(n));
      },
    };
  }

  root.GeneralListStore = { create, DB_NAME, PREFIX };
})(typeof self !== "undefined" ? self : globalThis);
