"""Run the 390 px review locally with the existing Web MapLibre distribution."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import argparse
import shutil

base = Path(__file__).resolve().parent
prefix = "/docs/design/crew-390/"
parser = argparse.ArgumentParser()
parser.add_argument("maplibre_dist", type=Path, help="Path to maplibre-gl 6.11.2/dist")
parser.add_argument("--port", type=int, default=4390, help="Port to bind (default 4390)")
args = parser.parse_args()
dist = args.maplibre_dist.resolve()
files = {prefix: (base / "index.html", "text/html; charset=utf-8")}
for name in ("index.html", "preview.css", "preview.js", "studio.js", "crew-map.js", "field.js",
             "sync.js", "agenda.js", "profile.js", "crack.jpg", "repair.jpg", "road.jpg"):
    files[prefix + name] = (base / name, None)
for name in ("maplibre-gl.mjs", "maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs", "maplibre-gl.css"):
    files[prefix + "lib/" + name] = (dist / name, None)
logo = "/assets/logo_hoanghai_icon.png"
files[logo] = (base.parents[2] / logo[1:], "image/png")
types = {".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css",
         ".html": "text/html", ".jpg": "image/jpeg"}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/", prefix + "**", prefix.rstrip("/")):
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
    print(f"http://127.0.0.1:{args.port}" + prefix, flush=True)
    server.serve_forever()
