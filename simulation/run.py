"""Komut satırından tek bir senaryo ya da serbest komut çalıştırır.

Örnekler:
    python simulation/run.py --list
    python simulation/run.py --scenario blocked_route
    python simulation/run.py --scenario stale_map --gif results/gifs/stale_map.gif
    python simulation/run.py --command "Kırmızı dosyayı masaya getir." --interactive
    python simulation/run.py --command "Mavi dosyayı toplantı masasına götür." --interpreter replay
    python simulation/run.py --scenario basic_fetch --interpreter gemini     # .env içinde GEMINI_API_KEY
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from grounded_planner.agent import AgentConfig  # noqa: E402
from grounded_planner.dialogue import ScriptedResponder, TerminalResponder  # noqa: E402
from grounded_planner.episode import Episode, Scenario, load_scenarios  # noqa: E402
from grounded_planner.interpreter import make_interpreter  # noqa: E402

COL = {"user": "\033[97m", "robot": "\033[96m", "plan": "\033[95m", "check": "\033[92m", "warn": "\033[93m",
       "error": "\033[91m", "info": "\033[90m"}
RESET = "\033[0m"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", action="store_true", help="senaryoları listele")
    ap.add_argument("--scenario", help="senaryo id")
    ap.add_argument("--command", help="serbest komut (senaryo yerine)")
    ap.add_argument("--answers", nargs="*", default=None, help="sorulara sırayla verilecek yanıtlar")
    ap.add_argument("--interactive", action="store_true", help="soruları terminalden yanıtla")
    ap.add_argument("--interpreter", default="rule_based", help="rule_based | gemini | ollama | claude | replay")
    ap.add_argument("--arch", default="grounded", help="grounded | direct_verified | direct")
    ap.add_argument("--perception", default="sim", help="sim (benzetim algılayıcı) | gemini (kamera karesi Gemini'ye gider)")
    ap.add_argument("--k", type=int, default=1, help="öz-tutarlılık örnek sayısı")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--gif", help="çalışmayı GIF olarak kaydet")
    ap.add_argument("--every", type=int, default=1, help="GIF için kaç adımda bir kare")
    args = ap.parse_args(argv)

    scenarios = {s.id: s for s in load_scenarios()}
    if args.list:
        for s in scenarios.values():
            print(f"{s.id:22s} {s.title}")
        return 0
    if args.scenario:
        sc = scenarios[args.scenario]
    elif args.command:
        sc = Scenario("free", "Serbest komut", args.command, answers=args.answers or [], max_ticks=600)
    else:
        ap.error("--scenario ya da --command verin")
    if args.answers is not None:
        sc.answers = args.answers
    responder = TerminalResponder() if args.interactive else ScriptedResponder(sc.answers)
    ep = Episode(sc, interpreter=make_interpreter(args.interpreter),
                 config=AgentConfig(arch=args.arch, self_consistency_k=args.k), seed=args.seed, responder=responder,
                 perception=args.perception)

    printed = 0
    frames = []
    stat = ep.static_view() if args.gif else None

    def on_tick(e: Episode):
        nonlocal printed
        for entry in e.agent.log[printed:]:
            if entry.kind != "info" or True:
                print(f"{COL.get(entry.kind, '')}[{entry.tick:3d}] {entry.kind:5s} {entry.text}{RESET}")
        printed = len(e.agent.log)
        if args.gif and (e.tick % args.every == 0 or e.done):
            from grounded_planner.render import draw_frame
            frames.append(draw_frame(stat, e.snapshot(), sc.title))

    print(f"\n▶ {sc.title}\n  komut: {sc.command}\n  dil katmanı: {ep.agent.interpreter.name} · mimari: {args.arch}"
          f" · algılama: {args.perception}\n")
    on_tick(ep)
    ep.run(on_tick=on_tick)
    r = ep.evaluate()
    print(f"\nSonuç: {r['outcome']} — {r['message']}")
    print(f"Adım: {r['ticks']}  yol: {r['path_len']}  soru: {r['questions']}  yeni rota: {r['replans']}  "
          f"arama: {r['searches']}  güvensiz eylem: {r['unsafe_exec'] + r['capability_violations']}")
    if sc.expect:
        print("Beklenti: " + ("✓ karşılandı" if r["pass"] else "✗ " + "; ".join(r["fail_reasons"])))
    if args.gif and frames:
        from grounded_planner.render import save_gif
        frames += [frames[-1]] * 3
        save_gif(frames, args.gif)
        print(f"GIF kaydedildi: {args.gif}")
    return 0 if (not sc.expect or r["pass"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
