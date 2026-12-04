"""Dev server on :8173 with caching disabled (so edited modules always reload). Run: python -I tools/serve.py"""
import http.server, os, functools
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def log_message(self, *a): pass
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
http.server.ThreadingHTTPServer(("", 8173), functools.partial(H, directory=root)).serve_forever()
