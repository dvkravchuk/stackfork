import json
import os
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "5411"))
CATALOG_URL = os.environ.get("CATALOG_URL")


def call(url):
    if not url:
        return "off"
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return {"url": url, "status": response.status, "body": response.read(200).decode(errors="replace")}
    except Exception as e:
        return {"url": url, "error": str(e)}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            body, kind = b"ok", "text/plain"
        else:
            body = json.dumps({"service": "orders-api", "language": "Python", "catalog": call(CATALOG_URL)}).encode()
            kind = "application/json"
        self.send_response(200)
        self.send_header("content-type", kind)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print(f"orders-api on http://localhost:{PORT}", flush=True)
    ThreadingHTTPServer(("localhost", PORT), Handler).serve_forever()
