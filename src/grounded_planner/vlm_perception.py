"""Camera perception with a vision-language model (Gemini).

The simulated :class:`~grounded_planner.perception.Detector` draws detections
from the ground truth with a noise model. This module replaces that with a real
model call: it **renders a camera frame** of what the robot can see (the room
it is in, within sensor range), sends the picture to Gemini and asks for a JSON
list of objects (category, colour, which labelled place it is on, confidence).

What the model is *not* given: object names, ids or categories as text. The
frame only shows coloured icons on furniture and short place labels (T1, D2,
...), so the model has to recognise a "file" or a "mug" from its shape and read
its colour from the pixels. The label tells us *where* the model saw something;
the object that is really at that place supplies the track id (the same tracker
simplification as the simulated detector). A detection at an empty place is a
hallucination: it is counted and dropped.

Calls are cached on what the camera can see. A new frame is sent only when the
visible scene changes (another room, an object moved or recoloured, a close-up
look), so a typical task costs a handful of calls, not one per tick. If the key
is missing or a call fails, the detector falls back to the simulated one and
leaves a note in the robot's log; the demo never stops.

    perception = GeminiVLMDetector(rng)            # GEMINI_API_KEY from .env
    Episode(..., detector=perception)

Every call is logged to ``logs/llm_calls.jsonl`` (backend ``gemini-vlm``) and
the frame that was sent is saved under ``logs/frames/``.
"""
from __future__ import annotations

import base64
import io
import json
import os
import random
import time
import urllib.request
from dataclasses import dataclass, field
from typing import Callable

from .perception import Detection, Detector
from .world import World

CATEGORIES = ("file", "laptop", "box", "plant", "mug", "bottle", "knife", "coffee")
COLORS = ("red", "orange", "blue", "green", "black", "gray", "white")
RGB = {"red": (220, 38, 38), "orange": (249, 115, 22), "blue": (37, 99, 235), "green": (22, 163, 74),
       "black": (24, 24, 27), "gray": (140, 140, 150), "white": (245, 245, 245)}

PROMPT = """You are the camera perception module of an indoor service robot.
The image is a top-down camera view of part of a room. Brown rectangles are furniture.
Each place on the furniture has a short white label (for example T1, D2). Objects are drawn as small icons.

List every object you can see. For each object give:
- "place": the label of the place it stands on (the label written next to it),
- "category": one of %s,
- "color": the main colour of the object, one of %s,
- "confidence": how sure you are, from 0 to 1.
Report only what is in the image. If you are unsure about a colour, still give your best guess with a lower confidence.
Answer with one JSON object and nothing else: {"objects": [{"place": "...", "category": "...", "color": "...", "confidence": 0.0}]}
""" % (", ".join(CATEGORIES), ", ".join(COLORS))


# ---------------------------------------------------------------- rendering
@dataclass
class Frame:
    png: bytes
    labels: dict[str, tuple[str, str]]          # place label -> (surface id, slot)
    visible: list[str] = field(default_factory=list)   # object ids drawn in the frame (for tests and logs)


def _visible_objects(world: World) -> list:
    rc = world.robot.cell
    room = world.room_of(rc)
    out = []
    for o in world.objects.values():
        if o.held or o.surface is None or o.surface == "__user__":
            continue
        s = world.surfaces[o.surface]
        if s.room != room:
            continue
        ox, oy = s.slots[o.slot]
        if abs(ox - rc[0]) + abs(oy - rc[1]) > world.robot.sensor_range:
            continue
        out.append(o)
    return out


def _draw_icon(d, cat: str, color: str, cx: float, cy: float, r: float) -> None:
    fill = RGB.get(color, (128, 128, 128))
    edge = (15, 15, 20)
    if cat == "file":
        x0, y0, x1, y1 = cx - r * .55, cy - r * .75, cx + r * .55, cy + r * .75
        d.polygon([(x0, y0), (x1 - r * .3, y0), (x1, y0 + r * .3), (x1, y1), (x0, y1)], fill=fill, outline=edge)
        for k in range(3):
            yy = y0 + r * (.55 + .3 * k)
            d.line([(x0 + r * .15, yy), (x1 - r * .15, yy)], fill=(255, 255, 255), width=2)
    elif cat == "laptop":
        d.rectangle([cx - r * .8, cy - r * .7, cx + r * .8, cy + r * .1], fill=fill, outline=edge, width=2)
        d.rectangle([cx - r * .65, cy - r * .58, cx + r * .65, cy], fill=(90, 120, 160))
        d.polygon([(cx - r * .95, cy + r * .2), (cx + r * .95, cy + r * .2), (cx + r * .8, cy + r * .6),
                   (cx - r * .8, cy + r * .6)], fill=fill, outline=edge)
    elif cat == "mug":
        d.rectangle([cx - r * .5, cy - r * .6, cx + r * .35, cy + r * .6], fill=fill, outline=edge, width=2)
        d.arc([cx + r * .15, cy - r * .35, cx + r * .8, cy + r * .35], -90, 90, fill=fill, width=max(3, int(r * .18)))
    elif cat == "bottle":
        d.rectangle([cx - r * .3, cy - r * .35, cx + r * .3, cy + r * .8], fill=fill, outline=edge, width=2)
        d.rectangle([cx - r * .14, cy - r * .7, cx + r * .14, cy - r * .35], fill=fill, outline=edge)
        d.rectangle([cx - r * .18, cy - r * .85, cx + r * .18, cy - r * .7], fill=(30, 30, 30))
    elif cat == "knife":
        d.polygon([(cx - r * .9, cy - r * .1), (cx + r * .3, cy - r * .2), (cx + r * .3, cy + r * .1),
                   (cx - r * .9, cy + r * .05)], fill=(200, 200, 210), outline=edge)
        d.rectangle([cx + r * .3, cy - r * .2, cx + r * .9, cy + r * .15], fill=fill, outline=edge)
    elif cat == "coffee":
        d.ellipse([cx - r * .8, cy + r * .2, cx + r * .8, cy + r * .7], fill=(230, 230, 230), outline=edge)
        d.rectangle([cx - r * .45, cy - r * .4, cx + r * .45, cy + r * .45], fill=fill, outline=edge, width=2)
        d.ellipse([cx - r * .45, cy - r * .55, cx + r * .45, cy - r * .25], fill=(110, 60, 30), outline=edge)
        for k in (-1, 0, 1):
            d.arc([cx + k * r * .25 - r * .1, cy - r * 1.05, cx + k * r * .25 + r * .1, cy - r * .6], 90, 270,
                  fill=(120, 120, 120), width=2)
    elif cat == "plant":
        d.polygon([(cx - r * .45, cy + r * .2), (cx + r * .45, cy + r * .2), (cx + r * .3, cy + r * .85),
                   (cx - r * .3, cy + r * .85)], fill=(150, 90, 50), outline=edge)
        for dx, dy in ((-.35, -.15), (.35, -.15), (0, -.5), (0, -.05)):
            d.ellipse([cx + (dx - .3) * r, cy + (dy - .3) * r, cx + (dx + .3) * r, cy + (dy + .3) * r],
                      fill=fill, outline=edge)
    elif cat == "box":
        d.rectangle([cx - r * .85, cy - r * .45, cx + r * .85, cy + r * .6], fill=fill, outline=edge, width=2)
        d.arc([cx - r * .4, cy - r * .85, cx + r * .4, cy - r * .1], 180, 360, fill=edge, width=3)
        d.line([(cx - r * .85, cy + r * .05), (cx + r * .85, cy + r * .05)], fill=edge, width=2)
    else:
        d.ellipse([cx - r * .6, cy - r * .6, cx + r * .6, cy + r * .6], fill=fill, outline=edge)


def render_camera_frame(world: World, focus: set[str] | None = None, px: int = 56) -> Frame:
    """Top-down picture of what the robot can see right now (its room, within sensor range).

    With ``focus`` the picture is cropped around those objects and drawn larger: a close-up look.
    """
    from PIL import Image, ImageDraw, ImageFont

    room = world.rooms[world.room_of(world.robot.cell)]
    objs = _visible_objects(world)
    x0, y0, x1, y1 = room.rect
    if focus:
        pts = [world.surfaces[o.surface].slots[o.slot] for o in objs if o.id in focus]
        if pts:
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            x0, x1 = max(x0, int(min(xs)) - 1), min(x1, int(max(xs)) + 1)
            y0, y1 = max(y0, int(min(ys)) - 1), min(y1, int(max(ys)) + 1)
            px = px * 2
    W, H = (x1 - x0 + 1) * px, (y1 - y0 + 1) * px
    img = Image.new("RGB", (W, H), (226, 222, 214))
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.load_default(size=max(12, px // 4))
    except TypeError:  # older Pillow
        font = ImageFont.load_default()

    def to_px(x, y):
        return (x - x0) * px, (y - y0) * px

    # floor grid
    for gx in range(x1 - x0 + 2):
        d.line([(gx * px, 0), (gx * px, H)], fill=(210, 205, 196))
    for gy in range(y1 - y0 + 2):
        d.line([(0, gy * px), (W, gy * px)], fill=(210, 205, 196))
    labels: dict[str, tuple[str, str]] = {}
    letter = {"table": "T", "desk": "D", "counter": "C", "shelf": "S"}
    used: dict[str, int] = {}
    for sid, s in sorted(world.surfaces.items()):
        if s.room != room.id:
            continue
        sx0, sy0, sx1, sy1 = s.rect
        if sx1 < x0 or sx0 > x1 or sy1 < y0 or sy0 > y1:
            continue
        a, b = to_px(sx0, sy0)
        c, e = to_px(sx1 + 1, sy1 + 1)
        d.rectangle([a, b, c, e], fill=(150, 105, 70), outline=(90, 60, 40), width=3)
        base = letter.get(s.category, "P")
        for slot in sorted(s.slots):
            used[base] = used.get(base, 0) + 1
            lab = f"{base}{used[base]}"
            labels[lab] = (sid, slot)
            sx, sy = s.slots[slot]
            if not (x0 <= sx <= x1 and y0 <= sy <= y1):
                continue
            cx, cy = to_px(sx + .5, sy + .5)
            d.text((cx - px * .45, cy + px * .22), lab, fill=(255, 255, 255), font=font)
    drawn = []
    for o in objs:
        sx, sy = world.surfaces[o.surface].slots[o.slot]
        if not (x0 <= sx <= x1 and y0 <= sy <= y1):
            continue
        cx, cy = to_px(sx + .5, sy + .5)
        _draw_icon(d, o.category, o.color, cx, cy - px * .1, px * .42)
        drawn.append(o.id)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Frame(buf.getvalue(), labels, drawn)


# ---------------------------------------------------------------- the model
def gemini_vision_client(model: str | None = None, api_key: str | None = None,
                         timeout: float = 40.0) -> Callable[[str, bytes], str]:
    """Return ``complete(prompt, png) -> text`` that calls Gemini with an image."""
    from .interpreter.http_llm import load_dotenv

    load_dotenv()
    model = model or os.environ.get("GEMINI_VLM_MODEL") or os.environ.get("GEMINI_MODEL", "gemini-flash-latest")
    key = api_key or os.environ.get("GEMINI_API_KEY", "")
    if not key:
        raise RuntimeError("GEMINI_API_KEY bulunamadı (.env dosyasına ekleyin)")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def complete(prompt: str, png: bytes) -> str:
        body = {"contents": [{"role": "user", "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": "image/png", "data": base64.b64encode(png).decode("ascii")}}]}],
                "generationConfig": {"temperature": 0, "responseMimeType": "application/json"}}
        req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), method="POST",
                                     headers={"Content-Type": "application/json", "x-goog-api-key": key})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            resp = json.loads(r.read().decode("utf-8"))
        cands = resp.get("candidates") or []
        if not cands:
            raise RuntimeError(f"Gemini boş yanıt döndü: {resp.get('promptFeedback')}")
        return "".join(p.get("text", "") for p in cands[0].get("content", {}).get("parts", []))

    complete.model = model  # type: ignore[attr-defined]
    return complete


class GeminiVLMDetector(Detector):
    """A detector that asks a vision-language model what is in the camera frame."""

    name = "gemini-vlm"

    def __init__(self, rng: random.Random | None = None, client: Callable[[str, bytes], str] | None = None,
                 max_calls: int = 40, p_detect: float = 0.97, p_color_confusion: float = 0.05,
                 log_dir: str | None = None):
        super().__init__(rng or random.Random(0), p_detect, p_color_confusion)
        self._client = client
        self._client_error = ""
        self.max_calls = max_calls
        self.calls = 0
        self.failures = 0
        self.hallucinations = 0
        self.fallback_ticks = 0
        self.disabled = False
        self.notes: list[str] = []
        self.transcript: list[dict] = []
        self.log_dir = log_dir or os.environ.get("GP_LLM_LOG_DIR", "logs")
        self._cache_key = None
        self._cache: list[Detection] = []

    # the client is created lazily so that a missing key only matters when the camera is used
    def _get_client(self):
        if self._client is None and not self._client_error:
            try:
                self._client = gemini_vision_client()
            except Exception as e:  # missing key
                self._client_error = str(e)
        return self._client

    def drain_notes(self) -> list[str]:
        out, self.notes = self.notes, []
        return out

    def _scene_key(self, world: World):
        objs = _visible_objects(world)
        return (world.room_of(world.robot.cell), tuple(sorted(self.focus)),
                tuple(sorted((o.id, o.surface, o.slot, o.color, o.category) for o in objs)))

    def observe(self, world: World, tick: int) -> list[Detection]:
        if self.disabled:
            self.fallback_ticks += 1
            return super().observe(world, tick)
        key = self._scene_key(world)
        if key == self._cache_key:
            return [Detection(d.track_id, d.category, d.color, d.confidence, d.surface, d.slot, tick)
                    for d in self._cache]
        client = self._get_client()
        if client is None:
            self.disabled = True
            self.notes.append(f"Görüntü modeli kullanılamıyor ({self._client_error}); benzetim algılayıcıya geçtim.")
            return super().observe(world, tick)
        if self.calls >= self.max_calls:
            self.disabled = True
            self.notes.append(f"Görüntü modeli çağrı sınırına ulaştı ({self.max_calls}); benzetim algılayıcıya geçtim.")
            return super().observe(world, tick)
        frame = render_camera_frame(world, self.focus or None)
        t0 = time.time()
        try:
            text = client(PROMPT, frame.png)
            self.calls += 1
            items = _parse(text)
        except Exception as e:
            self.failures += 1
            self._log(frame, "", time.time() - t0, f"{type(e).__name__}: {e}")
            if self.failures >= 2:
                self.disabled = True
                self.notes.append(f"Görüntü modeli iki kez yanıt vermedi ({type(e).__name__}); "
                                  "benzetim algılayıcıya geçtim.")
            return super().observe(world, tick)
        self._log(frame, text, time.time() - t0, "")
        dets = []
        for it in items:
            place = str(it.get("place", "")).strip().upper()
            if place not in frame.labels:
                self.hallucinations += 1
                continue
            sid, slot = frame.labels[place]
            occ = world.slot_occupant(sid, slot)
            if occ is None or occ.id not in frame.visible:
                self.hallucinations += 1
                continue
            cat = str(it.get("category", "")).lower()
            col = str(it.get("color", "")).lower()
            if cat not in CATEGORIES or col not in COLORS:
                self.hallucinations += 1
                continue
            try:
                conf = max(0.0, min(1.0, float(it.get("confidence", 0.5))))
            except (TypeError, ValueError):
                conf = 0.5
            dets.append(Detection(occ.id, cat, col, round(conf, 2), sid, slot, tick))
        self._cache_key, self._cache = key, dets
        return list(dets)

    def _log(self, frame: Frame, response: str, latency: float, error: str) -> None:
        path = ""
        try:
            os.makedirs(os.path.join(self.log_dir, "frames"), exist_ok=True)
            path = os.path.join(self.log_dir, "frames", f"{time.strftime('%Y%m%d-%H%M%S')}-{self.calls:03d}.png")
            with open(path, "wb") as f:
                f.write(frame.png)
        except OSError:
            path = ""
        entry = {"time": time.strftime("%Y-%m-%d %H:%M:%S"), "backend": self.name, "system": "",
                 "user": PROMPT + f"\n[image: {path or 'not saved'}; places: {', '.join(sorted(frame.labels))}]",
                 "response": response, "latency_s": round(latency, 3), "error": error}
        self.transcript.append(entry)
        try:
            with open(os.path.join(self.log_dir, "llm_calls.jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError:
            pass


def _parse(text: str) -> list[dict]:
    from .interpreter.http_llm import _extract_json

    d = _extract_json(text)
    objs = d.get("objects") if isinstance(d, dict) else None
    if not isinstance(objs, list):
        raise ValueError("no 'objects' list in the answer")
    return [o for o in objs if isinstance(o, dict)]


def make_detector(name: str, seed: int = 0, p_detect: float = 0.97, p_color_confusion: float = 0.05) -> Detector:
    """``sim`` (default, offline) or ``gemini`` (camera frame sent to Gemini)."""
    rng = random.Random(seed + 1000)
    if name in ("gemini", "gemini-vlm", "vlm"):
        return GeminiVLMDetector(rng, p_detect=p_detect, p_color_confusion=p_color_confusion)
    return Detector(rng, p_detect, p_color_confusion)
