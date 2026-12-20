"""Matplotlib renderer: GIF/PNG of an episode for the README and the report.

Same information as the web UI (map, objects, robot, path, what the robot
believes vs. the truth, plan steps and the latest log lines), drawn
off-screen so it also works on a server without a display.
"""
from __future__ import annotations

import io
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.patches as mpatches  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402
from PIL import Image  # noqa: E402

BG, PANEL, WALL, FURN, TEXT, MUTED = "#0b1020", "#111a2e", "#05080f", "#2b3550", "#e6eaf2", "#94a0b8"
ACCENT, OK, WARN, BAD, LLM = "#38bdf8", "#34d399", "#f5b841", "#f87171", "#a78bfa"
OBJ = {"red": "#ef4444", "orange": "#fb923c", "blue": "#3b82f6", "green": "#22c55e", "black": "#1f2937",
       "gray": "#9ca3af", "white": "#f8fafc"}
TINT = {"meeting_room": "#14203a", "office": "#13223a", "kitchen": "#1a1f33", "storage": "#171c30",
        "corridor": "#101727", "lobby": "#151d33", "server_room": "#1b1525"}
ICON = {"inbox": "gelen", "center": "orta", "outbox": "giden"}
LOGC = {"user": TEXT, "robot": ACCENT, "plan": LLM, "check": OK, "warn": WARN, "error": BAD, "info": MUTED}


def draw_frame(stat: dict, snap: dict, title: str = "", dpi: int = 80) -> Image.Image:
    W, H = stat["width"], stat["height"]
    fig = plt.figure(figsize=(14, 6.2), dpi=dpi, facecolor=BG)
    ax = fig.add_axes([0.01, 0.04, 0.63, 0.86])
    side = fig.add_axes([0.655, 0.04, 0.335, 0.86])
    for a in (ax, side):
        a.set_facecolor(BG)
        a.set_xticks([])
        a.set_yticks([])
        for s in a.spines.values():
            s.set_visible(False)
    ax.set_xlim(0, W)
    ax.set_ylim(H, 0)
    ax.set_aspect("equal")
    grid = stat["grid"]
    for y in range(H):
        for x in range(W):
            if grid[y][x] == 1:
                ax.add_patch(mpatches.Rectangle((x, y), 1, 1, color=WALL, lw=0))
    for r in stat["rooms"]:
        x0, y0, x1, y1 = r["rect"]
        ax.add_patch(mpatches.Rectangle((x0, y0), x1 - x0 + 1, y1 - y0 + 1, color=TINT.get(r["id"], PANEL), lw=0))
        ax.text(x0 + 0.2, y0 + 0.75, r["name"].upper() + (" (yetkisiz)" if r["restricted"] else ""),
                color=MUTED, fontsize=7, weight="bold")
    for z in stat["zones"]:
        x0, y0, x1, y1 = z["rect"]
        ax.add_patch(mpatches.Rectangle((x0, y0), x1 - x0 + 1, y1 - y0 + 1, facecolor="#3a1218", edgecolor="#7a2530",
                                        hatch="///", lw=0.5))
        ax.text(x0 + 0.2, y0 + 1.6, "MERDİVEN", color="#ffb4b4", fontsize=6.5, weight="bold")
    locked = set(snap["locked"])
    for d in stat["doors"]:
        x, y = d["cell"]
        ax.add_patch(mpatches.Rectangle((x + .1, y + .1), .8, .8, color="#5b2130" if d["id"] in locked else "#3a4b73"))
    for s in stat["surfaces"]:
        x0, y0, x1, y1 = s["rect"]
        ax.add_patch(mpatches.FancyBboxPatch((x0 + .05, y0 + .05), x1 - x0 + .9, y1 - y0 + .9,
                                             boxstyle="round,pad=0,rounding_size=0.2", color=FURN))
        for name, (sx, sy) in s["slots"].items():
            ax.add_patch(mpatches.Rectangle((sx - .45, sy - .45), .9, .9, fill=False, ec="#45537a", ls=":", lw=.8))
            if name in ICON:
                ax.text(sx - .45, sy + .95, ICON[name], color=MUTED, fontsize=5.5)
    dx, dy = stat["dock"]
    ax.add_patch(mpatches.Rectangle((dx + .15, dy + .15), .7, .7, fill=False, ec=ACCENT, lw=1))
    ux, uy = stat["user"]
    ax.add_patch(mpatches.Circle((ux + .5, uy + .5), .38, color="#f0abfc"))
    ax.text(ux - .5, uy - .2, "kullanıcı", color=TEXT, fontsize=6.5)
    for c in snap["blocked"]:
        ax.add_patch(mpatches.FancyBboxPatch((c[0] + .1, c[1] + .1), .8, .8, boxstyle="round,pad=0,rounding_size=0.15",
                                             color="#6b7280"))
    for c in snap["known_blocked"]:
        ax.plot([c[0] + .2, c[0] + .8], [c[1] + .2, c[1] + .8], color=WARN, lw=1.2)
        ax.plot([c[0] + .8, c[0] + .2], [c[1] + .2, c[1] + .8], color=WARN, lw=1.2)
    for name, c in snap["people"].items():
        ax.add_patch(mpatches.Circle((c[0] + .5, c[1] + .5), .38, color="#fb923c"))
        ax.text(c[0], c[1] - .15, name, color=TEXT, fontsize=6)
    rc = snap["robot"]["cell"]
    if snap["path"]:
        xs = [rc[0] + .5] + [p[0] + .5 for p in snap["path"]]
        ys = [rc[1] + .5] + [p[1] + .5 for p in snap["path"]]
        ax.plot(xs, ys, color=ACCENT, lw=1.4, ls="--", alpha=.9)
    truth = {o["id"]: o for o in snap["objects"]}
    for b in snap["belief"]:
        t = truth.get(b["id"])
        if t is None or abs(t["x"] - b["x"]) > .01 or abs(t["y"] - b["y"]) > .01 or t["color"] != b["color"]:
            ax.add_patch(mpatches.FancyBboxPatch((b["x"] - .4, b["y"] - .4), .8, .8, boxstyle="round,pad=0,rounding_size=0.15",
                                                 fill=False, ec=OBJ.get(b["color"], "#fff"), ls="--", lw=1))
            ax.text(b["x"] - .5, b["y"] - .5, "harita?", color=MUTED, fontsize=5.5)
    seen = {d["id"]: d for d in snap["detections"]}
    for o in snap["objects"]:
        if o["held"]:
            continue
        x, y = (ux + 1.4, uy + .5) if o["at_user"] else (o["x"], o["y"])
        ec = BAD if o["hazard"] else (OK if o["id"] in seen else "none")
        ax.add_patch(mpatches.FancyBboxPatch((x - .36, y - .36), .72, .72, boxstyle="round,pad=0,rounding_size=0.12",
                                             fc=OBJ.get(o["color"], "#ccc"), ec=ec, lw=1.5))
        if o["id"] in seen:
            d = seen[o["id"]]
            ax.text(x - .7, y + 1.0, f"{d['color']} {d['conf']:.2f}", color=OK if d["color"] == o["color"] else WARN,
                    fontsize=5.5)
    ax.add_patch(mpatches.Circle((rc[0] + .5, rc[1] + .5), 1.3, color=ACCENT, alpha=.12, lw=0))
    ax.add_patch(mpatches.Circle((rc[0] + .5, rc[1] + .5), .45, color=ACCENT))
    hx, hy = snap["robot"]["heading"]
    ax.plot([rc[0] + .5, rc[0] + .5 + hx * .4], [rc[1] + .5, rc[1] + .5 + hy * .4], color=BG, lw=2)
    if snap["robot"]["holding"]:
        o = truth.get(snap["robot"]["holding"])
        if o:
            ax.add_patch(mpatches.Rectangle((rc[0] + .7, rc[1] - .3), .55, .55, color=OBJ.get(o["color"], "#ccc")))

    # side panel
    side.set_xlim(0, 1)
    side.set_ylim(1, 0)
    y = 0.03
    side.text(0, y, "YORUM (dil katmanı)", color=MUTED, fontsize=7, weight="bold")
    y += .05
    side.text(0, y, snap["spec"] or "—", color=LLM, fontsize=7.5, family="monospace", wrap=True)
    y += .08
    side.text(0, y, "PLAN (HTN → davranış ağacı)", color=MUTED, fontsize=7, weight="bold")
    y += .045
    mark = {"pending": "○", "running": "✱", "done": "✓", "failed": "✗", "skipped": "–"}
    col = {"pending": MUTED, "running": ACCENT, "done": OK, "failed": BAD, "skipped": MUTED}
    for s in snap["steps"][:9]:
        side.text(0, y, f"{mark[s['status']]} {s['label']}"[:62], color=col[s["status"]], fontsize=7, family="monospace")
        y += .04
    y += .03
    side.text(0, y, "GÜNLÜK", color=MUTED, fontsize=7, weight="bold")
    y += .045
    lines = [l for l in snap["log"] if l["kind"] != "info"][-9:]
    for l in lines:
        txt = f"{l['tick']:>3} {l['text']}"
        for chunk in [txt[i:i + 70] for i in range(0, min(len(txt), 140), 70)]:
            side.text(0, y, chunk, color=LOGC.get(l["kind"], TEXT), fontsize=6.3, family="monospace")
            y += .036
            if y > .97:
                break
        if y > .97:
            break
    status = snap["phase"] if snap["phase"] != "done" else (snap["outcome"] or "done")
    fig.text(0.01, 0.95, title, color=TEXT, fontsize=11, weight="bold")
    fig.text(0.64, 0.95, f"t={snap['tick']}  ·  {status}  ·  {snap['interpreter']['name']}/{snap['arch']}",
             color=ACCENT, fontsize=9, ha="right", family="monospace")
    if snap.get("question"):
        fig.text(0.01, 0.005, "Robot soruyor: " + snap["question"]["text"][:140], color=WARN, fontsize=8)
    elif snap["phase"] == "done" and snap["message"]:
        fig.text(0.01, 0.005, "Sonuç: " + snap["message"][:150], color=OK if snap["outcome"] == "completed" else WARN,
                 fontsize=8)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", facecolor=BG)
    plt.close(fig)
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def save_gif(frames: list[Image.Image], path: str | Path, ms: int = 140) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    pal = [f.convert("P", palette=Image.ADAPTIVE, colors=128) for f in frames]
    durations = [ms] * len(pal)
    durations[-1] = 2500
    pal[0].save(path, save_all=True, append_images=pal[1:], duration=durations, loop=0, optimize=True)
