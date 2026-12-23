"""Check landmark consistency in the actual image, including camera and light passes."""
import json
import sys
from pathlib import Path
import cv2 as cv
import numpy as np

src, out = map(Path, sys.argv[1:3])
cfg = json.loads((src / "config.json").read_text(encoding="utf-8"))
scale = np.array(cfg["meta"]) / cfg["size"]
def read(key):
    return cv.imdecode(np.frombuffer((src / f"{key}.jpg").read_bytes(), np.uint8), cv.IMREAD_COLOR)
def gray(image):
    return cv.cvtColor(image, cv.COLOR_BGR2GRAY)

original = read("source")
base = gray(original)
times = cfg["times"]
regions = []
for region in cfg["regions"]:
    poly = np.int32(np.round(np.asarray(region["polygon"]) * scale))
    mask = np.zeros_like(base)
    cv.fillPoly(mask, [poly], 255)
    corners = cv.goodFeaturesToTrack(base, 180, .009, 7, mask=cv.erode(mask, np.ones((9, 9), np.uint8)))
    points = np.empty((0, 2), np.float32) if corners is None else corners.reshape(-1, 2)
    regions.append((region["name"], poly, points, []))

def track(frame, points):
    if len(points) < 8:
        return None
    opts = dict(winSize=(19, 19), maxLevel=3)
    q, ok, _ = cv.calcOpticalFlowPyrLK(base, frame, points, None, **opts)
    back, rev, _ = cv.calcOpticalFlowPyrLK(frame, base, q, None, **opts)
    good = (ok.ravel() * rev.ravel() > 0) & (np.linalg.norm(back-points, axis=1) < 1.25)
    if good.sum() < max(8, len(points)*.55):
        return None
    p, q = points[good], q[good]
    # Remove one common translation, rotation and uniform scale. Evaluate ALL tracked
    # corners, including RANSAC outliers, so an independently moving finger stays visible.
    matrix, _ = cv.estimateAffinePartial2D(p, q, ransacReprojThreshold=1.8)
    if matrix is None:
        return None
    error = np.linalg.norm(cv.transform(p[None], matrix)[0] - q, axis=1)
    center = np.mean(points,axis=0)
    shift = matrix[:,:2] @ center + matrix[:,2] - center
    return dict(offset=np.round(shift,3).tolist(), degrees=round(float(np.degrees(np.arctan2(matrix[1,0],matrix[0,0]))),3),
                tracked=len(p), p90=round(float(np.percentile(error, 90)), 3),
                maxError=round(float(error.max()), 3), scale=round(float(np.linalg.norm(matrix[:, 0])), 5))

for i, time in enumerate(times):
    frame = gray(read(i))
    for _, _, points, records in regions:
        records.append(track(frame, points))

results = []
warnings = set()
for n, (name, poly, points, records) in enumerate(regions):
    valid = [i for i, row in enumerate(records) if row is not None]
    peak = max(valid, key=lambda i: records[i]["p90"]) if valid else len(times)//2
    if len(valid) != len(records):
        warnings.add("RIGID_UNVERIFIED")
    if valid and records[peak]["p90"] > 2:
        warnings.add("RIGID_DRIFT")
    # Check independently varying magnification even when a common similarity fits.
    scales = [records[i]["scale"] for i in valid]
    if scales and max(scales) - min(scales) > .025:
        warnings.add("RIGID_SCALE")
    travel = np.ptp(np.array([records[i]["offset"] for i in valid]),axis=0).round(3).tolist() if valid else None
    results.append(dict(name=name, travel=travel, corners=len(points), valid=len(valid), peakTime=times[peak],
                        worst=records[peak], measurements=records))
    x, y, w, h = cv.boundingRect(poly)
    l, r = max(0,x-14), min(base.shape[1], x+w+14)
    top, bottom = max(0,y-14), min(base.shape[0], y+h+14)
    ratio = min(480/(r-l), 400/(bottom-top))
    size = (max(1,round((r-l)*ratio)), max(1,round((bottom-top)*ratio)))
    def panel(image, title):
        tile = cv.resize(image[top:bottom, l:r], size, interpolation=cv.INTER_AREA)
        tile = cv.copyMakeBorder(tile, 0, 27, 0, 0, cv.BORDER_CONSTANT, value=(27,20,19))
        cv.putText(tile, title, (6,size[1]+19), cv.FONT_HERSHEY_SIMPLEX, .48, (255,255,255), 1, cv.LINE_AA)
        return tile
    tiles = [panel(original, 'Source')]
    for d in [-.35, -.18, -.08, 0, .08, .18, .35, .65]:
        i = min(range(len(times)), key=lambda j: abs((times[j]-times[peak]-d+3)%6-3))
        stat = records[i]
        label = f'{times[i]:.2f} s   ' + (f'P90 {stat["p90"]:.2f}px' if stat else 'unverified')
        tiles.append(panel(read(i), label))
    if cfg["reviewTimes"]:
        indices = sorted(set(min(range(len(times)), key=lambda j: abs(times[j]-t)) for t in cfg["reviewTimes"]))
        for i in indices[:12]:
            tiles.append(panel(read(i), f"Requested {times[i]:.2f} s"))
        while len(tiles)%3:
            tiles.append(panel(original, "Source"))
    sheet = np.vstack([np.hstack(tiles[i:i+3]) for i in range(0,len(tiles),3)])
    (out/f"rigid-{n}.jpg").write_bytes(cv.imencode(".jpg",sheet,[cv.IMWRITE_JPEG_QUALITY,96])[1].tobytes())
summary = dict(size=cfg["meta"], times=times, regions=results, warnings=sorted(warnings))
(out/"rigid.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2), encoding="utf-8")
print([(r['name'],r['peakTime'],r['worst']) for r in results],sorted(warnings))
