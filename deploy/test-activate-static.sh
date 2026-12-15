#!/usr/bin/env bash
# Run the production activation script against local synthetic artifacts and HTTP.
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
python3 - "$script_dir/activate-static.sh" <<'PY'
import hashlib
import io
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from threading import Thread
from urllib.parse import urlsplit

with tempfile.TemporaryDirectory(prefix="cms-static-test.") as work:
    root = Path(work) / "site"
    root.mkdir()
    (root / ".cms-e-kids-deploy-root").write_text("cms_e_kids\n")
    current = root / "current"
    served = {"stale_index": False}
    first, second, third, fourth = (char * 40 + "-1-1" for char in "abcd")

    class Health(BaseHTTPRequestHandler):
        def do_GET(self):
            path = urlsplit(self.path).path
            if path not in ("/", "/cms-release.txt"):
                self.send_error(404)
                return
            target = current / ("index.html" if path == "/" else "cms-release.txt")
            if not target.is_file():
                self.send_error(404)
                return
            content = b"stale HTML\n" if path == "/" and served["stale_index"] else target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def log_message(self, *_):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Health) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()

        def run(release, *, valid_checksum=True, ok=True, message=None):
            bundle = Path(work) / "test.tar.gz"
            with tarfile.open(bundle, "w:gz") as archive:
                for name, payload in (
                    ("index.html", f"<!doctype html><title>{release}</title>\n"),
                    ("cms-release.txt", f"{release}\n"),
                ):
                    data = payload.encode()
                    entry = tarfile.TarInfo(name)
                    entry.size = len(data)
                    archive.addfile(entry, io.BytesIO(data))
            env = dict(
                os.environ,
                APP_ROOT=str(root),
                VPS_HEALTH_URL=f"http://127.0.0.1:{server.server_port}/",
                RELEASE_ID=release,
                BUNDLE_SHA256=hashlib.sha256(bundle.read_bytes()).hexdigest() if valid_checksum else "0" * 64,
                BUNDLE=str(bundle),
            )
            result = subprocess.run(
                ["bash", sys.argv[1]], env=env, capture_output=True, text=True, timeout=30,
            )
            assert (result.returncode == 0) == ok, result
            if message is not None:
                assert message in result.stderr, result
            return result

        try:
            current.mkdir()
            keep = current / "do-not-touch"
            keep.write_text("existing site\n")
            run(first, ok=False, message="không phải symlink")
            assert keep.read_text() == "existing site\n" and not current.is_symlink()
            keep.unlink()
            current.rmdir()

            served["stale_index"] = True
            run(first, ok=False, message="Không xác minh được")
            assert not current.exists() and not current.is_symlink(), "bad first release became current"

            served["stale_index"] = False
            run(second)
            assert current.readlink() == Path("releases") / second
            run(third)
            assert current.readlink() == Path("releases") / third
            assert (root / "releases" / second / "index.html").is_file()

            served["stale_index"] = True
            run(fourth, ok=False, message="Đã phục hồi symlink")
            assert current.readlink() == Path("releases") / third
            assert (current / "index.html").is_file()

            run("e" * 40 + "-1-1", valid_checksum=False, ok=False, message="không khớp SHA-256")
            assert current.readlink() == Path("releases") / third
        finally:
            server.shutdown()
            thread.join()

print("Deploy tĩnh: giữ current là thư mục, first-deploy thất bại, cập nhật, rollback và checksum đều đạt.")
PY
