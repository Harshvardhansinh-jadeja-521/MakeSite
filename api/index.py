"""
Vercel serverless entrypoint for the MakeSite API.

Vercel routes /api/* here (see vercel.json). The FastAPI app in Backend/main.py
defines its routes at the root (/health, /templates, ...), so this wrapper
strips the /api prefix before handing the request over.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "Backend"))

from main import app as backend_app  # noqa: E402

PREFIX = "/api"


async def app(scope, receive, send):
    if scope["type"] in ("http", "websocket"):
        path = scope.get("path", "")
        if path == PREFIX or path.startswith(PREFIX + "/"):
            scope = dict(scope)
            scope["path"] = path[len(PREFIX):] or "/"
            raw = scope.get("raw_path")
            if raw and raw.startswith(PREFIX.encode()):
                scope["raw_path"] = raw[len(PREFIX):] or b"/"
    await backend_app(scope, receive, send)
