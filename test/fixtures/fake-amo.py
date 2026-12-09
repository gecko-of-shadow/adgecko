#!/usr/bin/env python3
"""A fake addons.mozilla.org API for test/amo-sign.test.js.

    python3 -I test/fixtures/fake-amo.py

Runs scripts/amo-sign.py against a local server in a few scenarios (a new
version, a version that exists already, a failed validation, a signed file
that differs from the build, a signed file whose manifest.json Mozilla
rewrote, a refused signature, bad settings) and prints one
JSON object: per scenario the exit code, the output, the requests the server
saw (with the token checked against the secret) and what was written. The
test reads that object; this file asserts nothing itself.
"""
import base64
import hashlib
import hmac
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "amo-sign.py"
ISSUER = "user:12345:67"
SECRET = "test-secret-not-a-real-key-0123456789"
GUID = "@adgecko.test"
VERSION = "0.9.1"


def zip_bytes(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


MANIFEST = json.dumps({"manifest_version": 3, "name": "Test", "version": VERSION, "browser_specific_settings": {"gecko": {"id": GUID, "strict_min_version": "148.0"}}})
BUILD = {"manifest.json": MANIFEST, "bg.js": "console.log(1);\n", "rules/a.json": "[]\n"}
SIGNATURE = {"META-INF/cose.manifest": "m", "META-INF/cose.sig": "s", "META-INF/manifest.mf": "m", "META-INF/mozilla.rsa": "r", "META-INF/mozilla.sf": "s"}


def unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def check_token(header: str) -> dict:
    if not header or not header.startswith("JWT "):
        return {"present": False}
    head, body, sig = header[4:].split(".")
    want = hmac.new(SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest()
    claims = json.loads(unb64(body))
    return {
        "present": True,
        "alg": json.loads(unb64(head)).get("alg"),
        "valid": hmac.compare_digest(want, unb64(sig)),
        "iss": claims.get("iss"),
        "jti": claims.get("jti"),
        "lifetime": claims.get("exp", 0) - claims.get("iat", 0),
    }


def form_parts(ctype: str, body: bytes) -> dict:
    """Names, file names and sizes of a multipart body."""
    boundary = ctype.split("boundary=", 1)[1].encode()
    out = {}
    for part in body.split(b"--" + boundary)[1:-1]:
        head, _, data = part.partition(b"\r\n\r\n")
        data = data[:-2]
        disp = head.decode().split("Content-Disposition: ", 1)[1].split("\r\n", 1)[0]
        attrs = dict(a.strip().split("=", 1) for a in disp.split(";")[1:])
        name = attrs["name"].strip('"')
        out[name] = {"filename": attrs.get("filename", "").strip('"'), "size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "text": data.decode("utf-8", "replace") if len(data) < 64 else None}
    return out


def run(scenario: str, workdir: Path, env_extra: dict = None, args_extra: list = None) -> dict:
    seen = []
    state = {"upload_polls": 0, "version_polls": 0}
    signed_files = dict(BUILD, **SIGNATURE)
    if scenario == "tampered":
        signed_files["bg.js"] = "console.log(2);\n"
    if scenario in ("amended", "otherversion"):
        # Mozilla rewrites manifest.json when it signs (seen on the first
        # signed run): new layout, a key more (and here a byte order mark). Same add-on id
        # and version is fine.
        m = json.loads(MANIFEST)
        m["browser_specific_settings"]["gecko"]["x_signed_by"] = "fake-amo"
        if scenario == "otherversion":
            m["version"] = "0.9.2"
        signed_files["manifest.json"] = "\ufeff" + json.dumps(m, indent=2)
    signed = zip_bytes(signed_files)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def reply(self, code, obj=None, raw=None, headers=None):
            data = raw if raw is not None else json.dumps(obj or {}).encode()
            self.send_response(code)
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def handle_any(self):
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if n else b""
            ctype = self.headers.get("Content-Type") or ""
            entry = {"method": self.command, "path": self.path, "host": self.headers.get("Host"), "token": check_token(self.headers.get("Authorization")), "ctype": ctype.split(";")[0]}
            if ctype.startswith("multipart/"):
                entry["form"] = form_parts(ctype, body)
            elif ctype == "application/json":
                entry["json"] = json.loads(body)
            seen.append(entry)
            base = f"http://127.0.0.1:{port}"
            vpath = f"/api/v5/addons/addon/{GUID}/versions/"
            p = self.path
            if self.command == "GET" and p == vpath + VERSION + "/":
                if scenario == "exists":
                    return self.reply(200, {"id": 9, "version": VERSION, "channel": "unlisted", "source": base + "/src", "file": {"status": "unreviewed"}})
                return self.reply(404, {"detail": "Not found."})
            if self.command == "POST" and p == "/api/v5/addons/upload/":
                return self.reply(201, {"uuid": "u1", "processed": False})
            if self.command == "GET" and p == "/api/v5/addons/upload/u1/":
                state["upload_polls"] += 1
                if state["upload_polls"] < 2:
                    return self.reply(200, {"uuid": "u1", "processed": False})
                if scenario == "invalid":
                    return self.reply(200, {"uuid": "u1", "processed": True, "valid": False, "validation": {"errors": 1, "warnings": 0, "notices": 0, "messages": [{"type": "error", "message": "The bad thing", "file": "bg.js"}]}})
                return self.reply(200, {"uuid": "u1", "processed": True, "valid": True, "validation": {"errors": 0, "warnings": 2, "notices": 1, "messages": []}})
            if self.command == "PUT" and p == f"/api/v5/addons/addon/{GUID}/":
                return self.reply(201, {"guid": GUID, "version": {"id": 7, "edit_url": base + "/edit"}})
            if self.command == "PATCH" and p in (vpath + "7/", vpath + "9/"):
                return self.reply(200, {"id": 7})
            if self.command == "GET" and p in (vpath + "7/", vpath + "9/"):
                state["version_polls"] += 1
                if state["version_polls"] < 2:
                    return self.reply(200, {"file": {"status": "unreviewed"}})
                if scenario == "rejected":
                    return self.reply(200, {"file": {"status": "disabled"}})
                return self.reply(200, {"file": {"status": "public", "url": base + "/files/redirect"}})
            if self.command == "GET" and p == "/files/redirect":
                # Another host name for the same server: the token must not follow.
                return self.reply(302, raw=b"", headers={"Location": f"http://localhost:{port}/files/signed.xpi"})
            if self.command == "GET" and p == "/files/signed.xpi":
                return self.reply(200, raw=signed)
            return self.reply(500, {"detail": "fake-amo has no answer for " + self.command + " " + p})

        do_GET = do_POST = do_PUT = do_PATCH = handle_any

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    xpi = workdir / "adgecko-firefox.zip"
    xpi.write_bytes(zip_bytes(BUILD))
    src = workdir / "source.zip"
    src.write_bytes(zip_bytes({"README.md": "source\n"}))
    notes = workdir / "notes.md"
    notes.write_text("Notes for the reviewer.\n")
    out = workdir / f"signed-{scenario}.xpi"
    env = {k: v for k, v in os.environ.items() if not k.lower().endswith("_proxy")}
    env.update({"AMO_JWT_ISSUER": ISSUER, "AMO_JWT_SECRET": SECRET, "NO_PROXY": "*"})
    env.pop("GITHUB_ACTIONS", None)
    env.update(env_extra or {})
    args = [sys.executable, "-I", str(SCRIPT), "sign", "--xpi", str(xpi), "--source", str(src), "--notes", str(notes), "--out", str(out), "--api", f"http://127.0.0.1:{port}/api/v5/", "--poll", "0.01", "--timeout", "20"] + (args_extra or [])
    proc = subprocess.run(args, env=env, capture_output=True, text=True, timeout=60)
    server.shutdown()
    result = {"code": proc.returncode, "stdout": proc.stdout, "stderr": proc.stderr, "requests": seen, "wrote": out.exists(), "source_sha256": hashlib.sha256(src.read_bytes()).hexdigest(), "xpi_sha256": hashlib.sha256(xpi.read_bytes()).hexdigest()}
    if out.exists():
        result["out_sha256"] = hashlib.sha256(out.read_bytes()).hexdigest()
        result["signed_sha256"] = hashlib.sha256(signed).hexdigest()
    if scenario in ("new", "amended") and out.exists():
        upd = workdir / "updates.json"
        u = subprocess.run([sys.executable, "-I", str(SCRIPT), "updates", "--xpi", str(out), "--link", "https://example.org/dl/adgecko-firefox-0.9.1.xpi", "--out", str(upd)], capture_output=True, text=True, timeout=60)
        result["updates"] = {"code": u.returncode, "stderr": u.stderr, "json": json.loads(upd.read_text()) if upd.exists() else None}
    return result


def main() -> int:
    results = {"secret": SECRET, "issuer": ISSUER, "guid": GUID, "version": VERSION}
    with tempfile.TemporaryDirectory() as tmp:
        for scenario in ("new", "exists", "invalid", "tampered", "rejected", "amended", "otherversion"):
            d = Path(tmp) / scenario
            d.mkdir()
            results[scenario] = run(scenario, d)
        d = Path(tmp) / "padded"
        d.mkdir()
        results["padded"] = run("new", d, {"AMO_JWT_ISSUER": ISSUER + "\n", "AMO_JWT_SECRET": " " + SECRET + "\r\n"})
        d = Path(tmp) / "inner"
        d.mkdir()
        results["inner"] = run("new", d, {"AMO_JWT_ISSUER": "user:1 2"})
        d = Path(tmp) / "nokey"
        d.mkdir()
        results["nokey"] = run("new", d, {"AMO_JWT_SECRET": ""})
        d = Path(tmp) / "plainhttp"
        d.mkdir()
        results["plainhttp"] = run("new", d, None, ["--api", "http://example.org/api/v5/"])
    print(json.dumps(results))
    return 0


if __name__ == "__main__":
    sys.exit(main())
