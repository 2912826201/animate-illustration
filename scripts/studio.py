"""Portable CLI. Run with Python 3 from any directory. No shell or network calls."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent


def python_env():
    local = SKILL / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    for python in dict.fromkeys([str(local), sys.executable]):
        if Path(python).exists() and not subprocess.run(
                [python, "-B", "-c", "import numpy,cv2"], stderr=subprocess.DEVNULL).returncode:
            return python
    raise ValueError("Missing numpy / OpenCV. Install scripts/requirements.txt in .venv or the active interpreter.")


def node(script, *args):
    exe = shutil.which("node")
    if not exe:
        raise ValueError("Node.js not found. Install Node.js or use --build-only for an unverified draft.")
    subprocess.run([exe, str(HERE / (script + ".cjs")), *map(str, args)], check=True)


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def review(out, variants=None):
    html = out / "index.html"
    expected = sha(html)
    review_dir = out / "review"
    summary = {"htmlSha256": expected, "technical": "pending", "visual": "pending"}
    if variants:
        summary["trialPaths"] = {name: folder.relative_to(out).as_posix()
                                 for name, folder in zip(("split", "shared"), variants)}
    record = out / "report.json"
    save(record, summary)
    try:
        node("check", out, out / "qa")
        node("audition", out, review_dir)
        if variants:
            node("compare", out, *variants)
        test = load(out / "qa/test.json")
        if expected != test["htmlSha256"] or expected != sha(html):
            raise ValueError("HTML changed while measuring. Run --review again.")
        motion = load(out / "qa/motion.json")
        warnings = list(test.get("warnings",motion["warnings"]))
        if not variants and (out / "fit.json").is_file() and any(
                p.get("compare") for p in load(out / "fit.json")["parts"]):
            warnings.append("RECHECK_TIPS_AFTER_CUSTOM_BUILD")
        images = ["qa/mobile.jpg", "qa/crossings.jpg", "review/cycle.jpg", "review/takes.jpg"]
        if test.get("performance"):
            summary["performance"]=test["performance"]
            images.extend("qa/"+name+".jpg" for name in test["performance"]["sheets"])
        if test.get("rigidCount"):
            node("anatomy", out, out / "qa", python_env())
            anatomy = load(out / "qa/rigid.json")
            warnings.extend(anatomy["warnings"])
            summary["rigid"] = [{k:v for k,v in r.items() if k!="measurements"}
                                for r in anatomy["regions"]]
            if test.get("performance"):
                clean=load(out / "qa/structure/rigid.json")
                summary["structure"]=[{k:v for k,v in r.items() if k!="measurements"} for r in clean["regions"]]
                warnings.extend("RIGID_STRUCTURE_"+w.removeprefix("RIGID_") for w in clean["warnings"])
                images.extend(f"qa/structure/rigid-{i}.jpg" for i in range(test["rigidCount"]))
            images.extend(f"qa/rigid-{i}.jpg" for i in range(test["rigidCount"]))
        playback = load(review_dir / "playback.json")
        if playback["complete"]:
            images.append("review/playback.jpg")
        else:
            warnings.append("PLAYBACK_UNVERIFIED")
        if variants:
            images.insert(1, "review/tips.jpg")
        if (out / "reveal.png").is_file():
            images.append("reveal.png")
        if any(w.startswith("RIGID_") for w in warnings):
            action = "inspect-anatomy"
        elif "NO_LEAD_MOTION" in warnings or "NO_POSE" in warnings:
            action = "revise-motion"
        elif warnings:
            action = "inspect-warnings"
        else:
            action = "inspect-frames"
        summary.update(technical="pass", playback=playback["complete"], next=action, warnings=warnings, inspect=images,
                       mode=motion["mode"], sampleTime=motion["at"],
                       areaPercent={k: {i: v[i] for i in ("mean", "peak", "peakTime", "leadPeak")}
                                    for k, v in motion["layers"].items()})
    except Exception as error:
        summary.update(technical="incomplete", error=str(error))
        raise
    finally:
        save(record, summary)
    print(json.dumps(summary, ensure_ascii=True))


def build(args):
    import fit
    out = args.out
    if out.exists() and any(out.iterdir()):
        raise ValueError("Use a new output directory for each take, or --review OUT to check an existing page.")
    report = fit.run(args.source, args.plan, out, args.shader)
    # Preserve the inputs of the first playable build even if browser checks fail.
    inputs = out / "inputs"
    inputs.mkdir()
    shutil.copyfile(args.plan, inputs / "plan.json")
    if args.shader:
        shutil.copyfile(args.shader, inputs / "scene.glsl")
    matte = load(args.plan).get("matte")
    if matte:
        if matte in ("plan.json", "scene.glsl"):
            raise ValueError("Choose a separate matte filename")
        shutil.copyfile(args.plan.parent / matte, inputs / matte)
    save(out / "report.json", {"technical": "unverified", "visual": "pending",
                               "htmlSha256": sha(out / "index.html")})
    if args.build_only:
        return
    candidates = [part for part in report["parts"] if part.get("compare")]
    variants = []
    if candidates:
        for variant, action in [("split", "split"), ("shared", "shared-bend")]:
            folder = out
            if any(part["action"] != action for part in candidates):
                folder = out / "trials" / variant
                fit.run(args.source, args.plan, folder, args.shader, variant=variant)
            variants.append(folder)
    review(out, variants)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--doctor", action="store_true", help="test Python, Node, browser and WebGL 2")
    mode.add_argument("--review", type=Path, metavar="OUT", help="test an existing index.html in OUT")
    mode.add_argument("--build-only", action="store_true", help="unverified draft without a browser")
    for key in ("source", "plan", "out"):
        parser.add_argument(key, type=Path, nargs="?")
    parser.add_argument("--shader", type=Path)
    args = parser.parse_args()
    if args.review or args.doctor:
        if args.source or args.shader:
            parser.error("do not combine --review or --doctor with build inputs")
    elif not args.out:
        parser.error("provide IMAGE PLAN OUT [--shader SCENE]")
    if args.review:
        return review(args.review.resolve())
    if os.environ.get("ANIMATE_STUDIO_REEXEC") != str(HERE):
        python = python_env()
        if os.path.abspath(sys.executable) != os.path.abspath(python):
            env = dict(os.environ, ANIMATE_STUDIO_REEXEC=str(HERE), PYTHONUTF8="1")
            return subprocess.call([python, "-B", str(Path(__file__).resolve()), *sys.argv[1:]], env=env)
    if args.doctor:
        import cv2, numpy
        print(json.dumps(dict(python=sys.executable, numpy=numpy.__version__, opencv=cv2.__version__)), flush=True)
        return node("browser")
    build(args)


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        sys.exit(main())
    except subprocess.CalledProcessError as exc:
        sys.exit(exc.returncode)
    except (ValueError, OSError, TypeError, KeyError, ImportError, IndexError) as exc:
        sys.exit("studio: " + str(exc))
