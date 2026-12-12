#!/usr/bin/env python3
"""Local dev server for Psychedelic Explorer.

    python3 serve.py            # port 8775
    python3 serve.py 9000       # another port
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8775
ROOT = os.path.dirname(os.path.abspath(__file__))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


if __name__ == '__main__':
    handler = functools.partial(NoCacheHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(('0.0.0.0', PORT), handler) as httpd:
        print(f'Psychedelic Explorer on http://0.0.0.0:{PORT} (serving {ROOT})', flush=True)
        httpd.serve_forever()
