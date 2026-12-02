#!/usr/bin/env python3
"""带 gzip 压缩的静态服务器（把站点分享出去时用）。

用法：python3 serve.py [port]
"""
import gzip
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
GZIP_EXT = {'.html', '.js', '.css', '.json', '.svg', '.md', '.task', '.wasm'}
EXTRA_TYPES = {
    '.wasm': 'application/wasm',
    '.task': 'application/octet-stream',
    '.js': 'text/javascript; charset=utf-8',
}


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_head(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        if not os.path.isfile(path):
            self.send_error(404, 'File not found')
            return None

        ext = os.path.splitext(path)[1].lower()
        ctype = EXTRA_TYPES.get(ext) or self.guess_type(path)
        compress = ext in GZIP_EXT and 'gzip' in self.headers.get('Accept-Encoding', '')

        with open(path, 'rb') as handle:
            body = handle.read()
        if compress:
            body = gzip.compress(body, 5)

        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        if compress:
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Vary', 'Accept-Encoding')
        if ext in ('.html', '.js', '.css'):
            self.send_header('Cache-Control', 'no-store')
        else:
            self.send_header('Cache-Control', 'public, max-age=86400')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)
        return None


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(('0.0.0.0', port), Handler)
    print(f'serving {ROOT} on http://localhost:{port} (gzip enabled)')
    server.serve_forever()
