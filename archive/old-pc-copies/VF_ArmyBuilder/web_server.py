import json
import sys
import webbrowser
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
DATA_DIR = ROOT / "data"
PORT = 5001


class ArmyBuilderHandler(SimpleHTTPRequestHandler):
    def __init__(self, request, client_address, server):
        super().__init__(request, client_address, server, directory=str(WEB_DIR))

    def do_GET(self):
        if self.path.startswith("/api/"):
            self._api_get()
            return
        if self.path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def _api_get(self):
        route = self.path.split("?", 1)[0]
        if route == "/api/catalog":
            body = (DATA_DIR / "catalog.json").read_text(encoding="utf-8").encode("utf-8")
            self._send_json(200, body)
            return
        if route.startswith("/api/army/"):
            army_id = route.split("/api/army/", 1)[1].strip("/")
            path = DATA_DIR / "armies" / (army_id + ".json")
            if not path.exists():
                self._send_json(404, json.dumps({"error": "Army not found"}).encode("utf-8"))
                return
            body = path.read_text(encoding="utf-8").encode("utf-8")
            self._send_json(200, body)
            return
        self._send_json(404, json.dumps({"error": "Not found"}).encode("utf-8"))

    def _send_json(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    print("Valour & Fortitude - Army Builder")
    url = "http://127.0.0.1:%d" % PORT
    print("Open:", url)
    print("Leave this window open. Press Ctrl+C to stop.")
    try:
        server = HTTPServer(("127.0.0.1", PORT), ArmyBuilderHandler)
    except OSError as e:
        print("ERROR starting server:", e)
        sys.exit(1)
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()