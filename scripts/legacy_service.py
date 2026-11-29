"""Owned legacy Notes child: ephemeral loopback port, exit on parent stdin EOF."""

import json
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from portfolio.db import initialize
from portfolio.server import handler_for

database = sys.argv[1]
initialize(database)
server = ThreadingHTTPServer(("127.0.0.1", 0), handler_for(database))
server.daemon_threads = True


def parent_lifetime():
    sys.stdin.buffer.read()
    server.shutdown()


threading.Thread(target=parent_lifetime, daemon=True).start()
print(json.dumps({"port": server.server_port}), flush=True)
try:
    server.serve_forever(poll_interval=0.1)
finally:
    server.server_close()
