"""Run the Reporter 390 px review locally on port 4393."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import argparse
import shutil

base = Path(__file__).resolve().parent
design = base.parent
prefix = "/docs/design/reporter-390/"
parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=4393)
args = parser.parse_args()

files = {prefix: (base / "index.html", "text/html; charset=utf-8")}
for name in ("index.html", "reporter.css", "reporter-data.js", "reporter-app.js"):
    files[prefix + name] = (base / name, None)
files["/docs/design/shared-390/roadguard-390.css"] = (design / "shared-390" / "roadguard-390.css", "text/css")
files["/docs/design/shared-390/roadguard-shell.js"] = (design / "shared-390" / "roadguard-shell.js", "text/javascript")
for img in ("road.jpg", "crack.jpg", "repair.jpg"):
    files["/docs/design/crew-390/" + img] = (design / "crew-390" / img, "image/jpeg")
logo = "/assets/logo_hoanghai_icon.png"
files[logo] = (base.parents[2] / logo[1:], "image/png")
types = {".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png"}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/", prefix.rstrip("/")):
            self.send_response(302)
            self.send_header("Location", prefix)
            self.end_headers()
            return
        if path not in files or not files[path][0].is_file():
            self.send_error(404)
            return
        file, mime = files[path]
        with file.open("rb") as stream:
            self.send_response(200)
            self.send_header("Content-Type", mime or types[file.suffix])
            self.send_header("Content-Length", str(file.stat().st_size))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            shutil.copyfileobj(stream, self.wfile)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"http://127.0.0.1:{args.port}{prefix}", flush=True)
    server.serve_forever()
