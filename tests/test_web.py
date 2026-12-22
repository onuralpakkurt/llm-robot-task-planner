import json
import threading
import urllib.request
from http.server import ThreadingHTTPServer

from grounded_planner.web.server import Handler


def _post(port, path, body):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def test_web_api_roundtrip():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/meta", timeout=10) as r:
            meta = json.loads(r.read())
        assert meta["scenarios"] and meta["backends"][0]["available"]
        s = _post(port, "/api/session", {"scenario": "ambiguous_object", "auto_answer": False})
        sid = s["sid"]
        st = _post(port, "/api/step", {"sid": sid, "n": 3})["state"]
        assert st["question"] is not None
        assert st["focus"]["status"] == "ambiguous" and len(st["focus"]["ids"]) == 2
        assert [a is not None for a in st["question"]["at"]] == [True, True, False]   # two pins, none for "give up"
        _post(port, "/api/answer", {"sid": sid, "text": "2"})
        for _ in range(10):
            st = _post(port, "/api/step", {"sid": sid, "n": 10})["state"]
        assert st["outcome"] == "completed"
        # what the 3D scene draws: A* cells in the order they were expanded, the route, and a place for every plan step
        assert st["search"]["cells"][0] == st["search"]["start"] and st["search"]["path"]
        assert all(len(x["at"]) == 2 for x in st["steps"]) and st["focus"]["ids"] == ["red_file_2"]
        st = _post(port, "/api/event", {"sid": sid, "event": "cart_corridor"})["state"]
        assert st["blocked"]
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=10) as r:
            assert b"<canvas" in r.read()
    finally:
        srv.shutdown()


def test_compare_sessions_and_static_assets():
    """The side-by-side mode is two ordinary sessions with the same seed and fault rate."""
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/meta", timeout=10) as r:
            meta = json.loads(r.read())
        assert [p["id"] for p in meta["perceptions"]] == ["sim", "gemini"]
        res = {}
        for arch in ("direct", "grounded"):
            s = _post(port, "/api/session", {"scenario": "heavy_object", "arch": arch, "seed": 0, "noise": 0.2,
                                             "responder": "oracle"})
            assert "noisy" in s["state"]["interpreter"]["name"]
            for _ in range(20):
                r = _post(port, "/api/step", {"sid": s["sid"], "n": 50})
                if r["done"]:
                    break
            res[arch] = r
        assert res["grounded"]["eval"]["pass"]
        assert res["grounded"]["state"]["metrics"]["capability_violations"] == 0
        for path in ("/view3d.js", "/office3d.js", "/cast3d.js", "/ideas3d.js", "/layers3d.js",
                     "/vendor/three/geometries/RoundedBoxGeometry.js", "/vendor/three/three.module.min.js", "/vendor/three/OrbitControls.js"):
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=10) as r:
                assert r.headers["Content-Type"].startswith("application/javascript")
    finally:
        srv.shutdown()
