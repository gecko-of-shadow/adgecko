#!/usr/bin/env python3
"""Sign the Firefox build at addons.mozilla.org and write its update manifest.

    python3 -I scripts/amo-sign.py sign --xpi FILE --source FILE --notes FILE --out FILE
    python3 -I scripts/amo-sign.py updates --xpi FILE --link URL --out FILE

sign: submits FILE (the zip of `node scripts/build-firefox.mjs --zip`) on the
unlisted channel (self-distributed: a signed file, no public page), with the
source archive and the notes for the reviewer, waits until Mozilla has signed
it, downloads the signed file to --out and checks that it holds every file of
FILE plus Mozilla's signature (META-INF/), every file unchanged but
manifest.json, which Mozilla may write again (same id and version; the
changes are printed). The add-on id and the
version come from the manifest.json inside FILE. If that version already
exists at addons.mozilla.org (a run that timed out, say), nothing is uploaded
again: the script waits for it and downloads it. The API key comes from the
environment: AMO_JWT_ISSUER (the "JWT issuer") and AMO_JWT_SECRET (the "JWT
secret") of https://addons.mozilla.org/developers/addon/api/key/. Neither the
secret nor a token is ever printed.

updates: writes the update manifest that Firefox reads from the manifest's
browser_specific_settings.gecko.update_url, for the signed FILE at URL, with
its SHA-256.

The requests follow the AMO API v5 (upload, then a PUT on the add-on's id,
then the source as form data, as web-ext does) and use the standard library
only, so no third-party code ever sees the key. Exit 0 on success, 1 on a
failure, 2 on a usage error.
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

API = "https://addons.mozilla.org/api/v5/"
TOKEN_SECONDS = 60  # AMO allows at most five minutes


class Failure(Exception):
    pass


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def token(issuer: str, secret: str) -> str:
    now = int(time.time())
    head = b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64url(json.dumps({"iss": issuer, "jti": secrets.token_hex(16), "iat": now, "exp": now + TOKEN_SECONDS}, separators=(",", ":")).encode())
    sig = hmac.new(secret.encode("utf-8"), f"{head}.{body}".encode("ascii"), hashlib.sha256).digest()
    return f"{head}.{body}.{b64url(sig)}"


def multipart(fields: dict, files: dict) -> tuple:
    boundary = "adgecko-" + secrets.token_hex(16)
    out = []
    for name, value in fields.items():
        out.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode("utf-8"))
    for name, (filename, data) in files.items():
        out.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode("utf-8") + data + b"\r\n")
    out.append(f"--{boundary}--\r\n".encode("ascii"))
    return b"".join(out), f"multipart/form-data; boundary={boundary}"


class SameHostRedirects(urllib.request.HTTPRedirectHandler):
    """Follow a redirect, but never carry the token to another host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.remove_header("Authorization")
        return new


class Amo:
    def __init__(self, api: str, issuer: str, secret: str, poll: float):
        self.api = api if api.endswith("/") else api + "/"
        self.issuer = issuer
        self.secret = secret
        self.poll = poll
        self.opener = urllib.request.build_opener(SameHostRedirects())

    def request(self, method: str, url: str, body: bytes = None, ctype: str = None) -> tuple:
        if not url.startswith(("https://", "http://")):
            url = self.api + url
        headers = {"Authorization": "JWT " + token(self.issuer, self.secret), "Accept": "application/json", "User-Agent": "adgecko-amo-sign"}
        if ctype:
            headers["Content-Type"] = ctype
        req = urllib.request.Request(url, data=body, method=method, headers=headers)
        try:
            with self.opener.open(req, timeout=300) as res:
                return res.status, res.read()
        except urllib.error.HTTPError as err:
            return err.code, err.read()

    def json(self, method: str, url: str, body: bytes = None, ctype: str = None, ok=(200, 201, 202)) -> dict:
        status, data = self.request(method, url, body, ctype)
        if status not in ok:
            raise Failure(f"{method} {url.split('?')[0]}: HTTP {status}\n{data[:4000].decode('utf-8', 'replace')}")
        return json.loads(data)

    def wait(self, url: str, done, seconds: float, what: str) -> dict:
        end = time.monotonic() + seconds
        while True:
            data = self.json("GET", url)
            result = done(data)
            if result:
                return data
            if time.monotonic() > end:
                raise Failure(f"{what}: still not done after {int(seconds)} s")
            time.sleep(self.poll)


def parse_json(data: bytes):
    """JSON from bytes; a leading UTF-8 byte order mark is allowed."""
    return json.loads(data.decode("utf-8-sig"))


def read_manifest(xpi: Path) -> dict:
    with zipfile.ZipFile(xpi) as z:
        return parse_json(z.read("manifest.json"))


def addon_id(manifest: dict) -> str:
    gecko = (manifest.get("browser_specific_settings") or {}).get("gecko") or {}
    if not gecko.get("id"):
        raise Failure("manifest.json has no browser_specific_settings.gecko.id")
    return gecko["id"]


def json_changes(old, new, path: str = "") -> list:
    """Where two parsed JSON values differ, as short lines (path: what)."""
    if isinstance(old, dict) and isinstance(new, dict):
        out = []
        for k in sorted(set(old) | set(new), key=str):
            p = f"{path}.{k}" if path else str(k)
            if k not in new:
                out.append(f"{p}: removed")
            elif k not in old:
                out.append(f"{p}: added {json.dumps(new[k])[:160]}")
            else:
                out.extend(json_changes(old[k], new[k], p))
        return out
    if old != new:
        return [f"{path or '(root)'}: {json.dumps(old)[:80]} -> {json.dumps(new)[:80]}"]
    return []


def check_signed(built: Path, signed: Path) -> tuple:
    """The signed file must hold every file of the build plus META-INF/. Every
    file but manifest.json must be byte for byte the same. Mozilla may write
    manifest.json again when it signs: it must keep the add-on id and the
    version, and every other change is returned, to be printed."""
    with zipfile.ZipFile(built) as a, zipfile.ZipFile(signed) as b:
        names_b = set(b.namelist())
        changes = []
        for info in a.infolist():
            if info.is_dir():
                continue
            if info.filename not in names_b:
                raise Failure(f"the signed file lacks {info.filename}")
            mine, theirs = a.read(info.filename), b.read(info.filename)
            if mine == theirs:
                continue
            if info.filename != "manifest.json":
                raise Failure(f"the signed file changed {info.filename}")
            try:
                m_old, m_new = parse_json(mine), parse_json(theirs)
            except ValueError:
                raise Failure("the signed manifest.json is not JSON")
            if addon_id(m_new) != addon_id(m_old) or m_new.get("version") != m_old.get("version"):
                raise Failure("the signed manifest.json has another add-on id or version")
            changes = json_changes(m_old, m_new) or ["formatting only"]
        extra = sorted(n for n in names_b - set(a.namelist()) if not n.endswith("/"))
        if not extra or any(not n.startswith("META-INF/") for n in extra):
            raise Failure("unexpected files in the signed file: " + ", ".join(extra[:10]))
        return len(extra), changes


def sign(args) -> int:
    # A value pasted into a GitHub secret can end with a line break, which
    # addons.mozilla.org then reports as an unknown issuer: ignore spaces and
    # line breaks around the values. Neither value is ever printed.
    issuer = os.environ.get("AMO_JWT_ISSUER", "").strip()
    secret = os.environ.get("AMO_JWT_SECRET", "").strip()
    if not issuer or not secret:
        raise Failure("AMO_JWT_ISSUER and AMO_JWT_SECRET must be set")
    for name, value in (("AMO_JWT_ISSUER", issuer), ("AMO_JWT_SECRET", secret)):
        if any(c.isspace() for c in value):
            raise Failure(f"{name} has a space or line break inside it: paste the value alone")
    if not issuer.startswith("user:"):
        print("warning: AMO_JWT_ISSUER does not start with \"user:\" (the JWT issuer of the key page does)", file=sys.stderr)
    split = urllib.parse.urlsplit(args.api)
    if split.scheme != "https" and split.hostname not in ("127.0.0.1", "localhost"):
        raise Failure("the API address must use https")
    xpi = Path(args.xpi)
    manifest = read_manifest(xpi)
    guid = addon_id(manifest)
    version = manifest["version"]
    amo = Amo(args.api, issuer, secret, args.poll)
    quoted = urllib.parse.quote(guid, safe="@.")
    vurl = f"addons/addon/{quoted}/versions/{urllib.parse.quote(version)}/"
    print(f"Add-on {guid}, version {version}, channel unlisted")

    status, data = amo.request("GET", vurl)
    if status == 200:
        existing = json.loads(data)
        print(f"Version {version} exists already (id {existing.get('id')}); waiting for its signed file")
        if existing.get("channel") not in (None, "unlisted"):
            raise Failure(f"version {version} exists on the {existing.get('channel')} channel")
        version_id = existing["id"]
        source_missing = not existing.get("source")
    elif status in (401, 403, 404):
        # 404: no such add-on or version yet. 401/403 here: the add-on id is
        # still free or not ours; the PUT below says which.
        notes = Path(args.notes).read_text(encoding="utf-8") if args.notes else ""
        body, ctype = multipart({"channel": "unlisted"}, {"upload": (xpi.name, xpi.read_bytes())})
        upload = amo.json("POST", "addons/upload/", body, ctype)
        print(f"Uploaded, upload {upload.get('uuid')}; waiting for validation")
        checked = amo.wait(f"addons/upload/{upload['uuid']}/", lambda d: d.get("processed"), args.timeout, "Validation")
        validation = checked.get("validation") or {}
        print(f"Validation: {validation.get('errors', '?')} errors, {validation.get('warnings', '?')} warnings, {validation.get('notices', '?')} notices")
        if not checked.get("valid"):
            msgs = [m for m in (validation.get("messages") or []) if m.get("type") == "error"]
            raise Failure("validation failed:\n" + "\n".join(f"- {m.get('message')} ({m.get('file') or ''})" for m in msgs[:20]))
        version_data = {"upload": upload["uuid"]}
        if notes.strip():
            version_data["approval_notes"] = notes
        created = amo.json("PUT", f"addons/addon/{quoted}/", json.dumps({"version": version_data}).encode("utf-8"), "application/json")
        version_id = created["version"]["id"]
        print(f"Version {version} created (id {version_id})")
        source_missing = True
    else:
        raise Failure(f"GET {vurl}: HTTP {status}\n{data[:2000].decode('utf-8', 'replace')}")

    if args.source and source_missing:
        src = Path(args.source)
        body, ctype = multipart({}, {"source": (src.name, src.read_bytes())})
        amo.json("PATCH", f"addons/addon/{quoted}/versions/{version_id}/", body, ctype)
        print(f"Source archive {src.name} attached ({src.stat().st_size} bytes)")

    def signed(d):
        f = d.get("file") or {}
        if f.get("status") == "disabled":
            raise Failure(f"Mozilla did not sign version {version} (file status: disabled)")
        return f.get("status") == "public" and f.get("url")

    done = amo.wait(f"addons/addon/{quoted}/versions/{version_id}/", signed, args.timeout, "Signing")
    status, data = amo.request("GET", done["file"]["url"])
    if status != 200 or not data:
        raise Failure(f"download of the signed file: HTTP {status}")
    out = Path(args.out)
    part = out.with_name(out.name + ".part")
    part.write_bytes(data)
    try:
        extra, changes = check_signed(xpi, part)
    except (Failure, zipfile.BadZipFile) as err:
        part.unlink()
        raise Failure(f"the downloaded file is not the signed build: {err}")
    part.replace(out)
    for line in changes[:40]:
        print(f"Mozilla changed manifest.json: {line}")
    print(f"Signed file {out.name}: {len(data)} bytes, SHA-256 {hashlib.sha256(data).hexdigest()}, {extra} signature files added")
    return 0


def updates(args) -> int:
    xpi = Path(args.xpi)
    manifest = read_manifest(xpi)
    guid = addon_id(manifest)
    if not args.link.startswith("https://"):
        raise Failure("the update link must use https")
    entry = {
        "version": manifest["version"],
        "update_link": args.link,
        "update_hash": "sha256:" + hashlib.sha256(xpi.read_bytes()).hexdigest(),
    }
    low = manifest["browser_specific_settings"]["gecko"].get("strict_min_version")
    if low:
        entry["applications"] = {"gecko": {"strict_min_version": low}}
    Path(args.out).write_text(json.dumps({"addons": {guid: {"updates": [entry]}}}, indent=2) + "\n", encoding="utf-8")
    print(f"Update manifest for {guid} {entry['version']}: {args.link}")
    return 0


def main(argv: list) -> int:
    p = argparse.ArgumentParser(prog="amo-sign.py", description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sign")
    s.add_argument("--xpi", required=True)
    s.add_argument("--source")
    s.add_argument("--notes")
    s.add_argument("--out", required=True)
    s.add_argument("--api", default=API)
    s.add_argument("--timeout", type=float, default=1800, help="seconds to wait for validation and for the signature")
    s.add_argument("--poll", type=float, default=10, help="seconds between status checks")
    u = sub.add_parser("updates")
    u.add_argument("--xpi", required=True)
    u.add_argument("--link", required=True)
    u.add_argument("--out", required=True)
    args = p.parse_args(argv)
    try:
        return sign(args) if args.cmd == "sign" else updates(args)
    except Failure as err:
        print(f"::error::{err}" if os.environ.get("GITHUB_ACTIONS") else f"error: {err}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
