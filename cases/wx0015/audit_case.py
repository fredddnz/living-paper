"""Build the local WX0015 natural-gap evidence ledger. Read-only research inputs."""
import argparse
import csv
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import cv2


EXPORT = "Ball_Trajectory_Repair__4_10_2026__FINALCHANGE_"
DEV_MEDIA = "Coding/1.Football Video Clips, GSR-GT,GSR-Output"
EXT_MEDIA = "Game State Reconstruction Github/sn-gamestate/data/SoccerNetGS/test"
DEMO = {"development": "SNGS-021", "external46": "SNGS-117"}
EXTRA_WINDOW = ("SNGS-118", 340, 342)
BINS = {"1": (1, 1), "2-3": (2, 3), "4-7": (4, 7), "8+": (8, math.inf)}
CELLS = ("both", "full_only", "linear_only", "neither")
PAPER_HITS = {"development": (7236, 3760, 5692), "external46": (31623, 17429, 19931)}
TOL = 20.0


def digest(data):
    return hashlib.sha256(data).hexdigest()


def point(row, x, y):
    a, b = row[x], row[y]
    if a == "" and b == "":
        return None
    p = (float(a), float(b))
    if not all(map(math.isfinite, p)):
        raise ValueError(f"Non-finite coordinate: {p}")
    return p


def read_coordinates(export, split, bindings):
    suffixes = ("reference", "YOLO26s_coordinates", "BR-26s-Full_coordinates")
    tables, hashes = [], {}
    for suffix in suffixes:
        name = f"{split}_{suffix}.csv"
        path = export / "data" / name
        hashes[name] = digest(path.read_bytes())
        assert hashes[name] == bindings[f"data/{name}"], name
        rows = defaultdict(dict)
        with path.open(encoding="utf-8-sig", newline="") as stream:
            for r in csv.DictReader(stream):
                clip, frame = r["source_key"], int(r["frame_idx"])
                if frame in rows[clip]:
                    raise ValueError(f"Duplicate canonical key {clip} {frame}")
                rows[clip][frame] = ((str(r["image_id"]), point(r, "gt_x_center", "gt_y_center"))
                                     if suffix == "reference" else point(r, "x", "y"))
        tables.append(dict(rows))
    ref, yolo, full = tables
    assert ref.keys() == yolo.keys() == full.keys()
    counts = Counter()
    for clip in ref:
        assert ref[clip].keys() == yolo[clip].keys() == full[clip].keys()
        for f, (_, gt) in ref[clip].items():
            counts["n"] += 1
            counts["yolo"] += yolo[clip][f] is not None and math.dist(yolo[clip][f], gt) <= TOL
            counts["full"] += full[clip][f] is not None and math.dist(full[clip][f], gt) <= TOL
    assert tuple(counts[k] for k in ("n", "yolo", "full")) == PAPER_HITS[split], counts
    return ref, yolo, full, hashes, dict(counts)


def annotation_map(folder, ref):
    label = folder / "Labels-GameState.json"
    payload = label.read_bytes()
    obj = json.loads(payload)
    info = obj["info"]
    images = {int(Path(im["file_name"]).stem): im for im in obj["images"]}
    assert set(images) == set(range(1, int(info["seq_length"]) + 1))
    ball_id, = [c["id"] for c in obj["categories"] if c["name"].lower() == "ball"]
    balls = defaultdict(list)
    for a in obj["annotations"]:
        if a.get("category_id") == ball_id:
            balls[str(a["image_id"])].append(a)
    labels, identity, counts = {}, {}, Counter()
    for f, im in images.items():
        image_id = str(im["image_id"])
        if f in ref:
            assert ref[f][0] == image_id, (folder.name, f, image_id, ref[f][0])
        ans = balls[image_id]
        if not im.get("is_labeled") or not ans:
            status = "no_ball_reference"
        elif len(ans) != 1:
            status = "multiple_ball_records"
        elif f not in ref:
            status = "no_paper_row"
        else:
            ann, box = ans[0], ans[0]["bbox_image"]
            coord = (float(box["x_center"]), float(box["y_center"]))
            if box["w"] <= 0 or box["h"] <= 0 or not all(map(math.isfinite, coord)):
                status = "invalid_ball_box"
            elif math.dist(coord, ref[f][1]) > 1e-6:
                status = "reference_disagrees"
            elif ann.get("track_id") is None:
                status = "no_ball_track_id"
            else:
                status = "ok"
                identity[f] = str(ann["track_id"])
        labels[f] = status
        counts[status] += 1
    return info, images, labels, identity, dict(counts), digest(payload)


def media_check(folder, split, info, images, extra_frames):
    total = int(info["seq_length"])
    assert total == 750 and int(info["frame_rate"]) == 25, (folder, info)
    probes = sorted({1, total // 2, total, *extra_frames})
    sample_hashes = {}
    if split == "development":
        media = folder / (f"{int(info['id']):03d}.mp4")
        reader = cv2.VideoCapture(str(media))
        try:
            assert reader.isOpened()
            assert round(reader.get(cv2.CAP_PROP_FRAME_COUNT)) == total
            assert abs(reader.get(cv2.CAP_PROP_FPS) - float(info["frame_rate"])) < 0.1
            for f in probes:
                reader.set(cv2.CAP_PROP_POS_FRAMES, f - 1)
                ok, image = reader.read()
                assert ok and image.shape[:2] == (images[f]["height"], images[f]["width"]), (media, f)
                sample_hashes[str(f)] = digest(image.tobytes())
        finally:
            reader.release()
        kind, hash_kind = "mp4", "decoded BGR bytes (OpenCV build dependent)"
        media_signature = digest(media.read_bytes())
    else:
        media = folder / "img1"
        files = {p.name for p in media.glob("*.jpg")}
        assert files == {im["file_name"] for im in images.values()}, media
        for f in probes:
            frame = media / images[f]["file_name"]
            image = cv2.imread(str(frame))
            assert image is not None and image.shape[:2] == (images[f]["height"], images[f]["width"]), (media, f)
            sample_hashes[str(f)] = digest(frame.read_bytes())
        kind, hash_kind = "jpeg-sequence", "source JPEG bytes"
        media_signature = None
    dim = sorted({(int(im["width"]), int(im["height"])) for im in images.values()})
    return dict(path=str(media), kind=kind, length=total, fps=int(info["frame_rate"]),
                width_height=dim, mp4_sha256=media_signature, probe_hash_kind=hash_kind,
                decoded_frame_probes=sample_hashes)


def gaps(raw):
    """Find runs of explicit null detector output. Missing CSV keys are unknown states."""
    missing = sorted(f for f, xy in raw.items() if xy is None)
    if not missing:
        return
    first = last = missing[0]
    for f in missing[1:]:
        if f != last + 1:
            yield first - 1, last + 1
            first = f
        last = f
    yield first - 1, last + 1


def score_clip(split, clip, ref, raw, full, status, track):
    rows, examples, excluded = [], {}, Counter()
    for left, right in gaps(raw):
        frames = range(left, right + 1)
        if raw.get(left) is None or raw.get(right) is None:
            excluded["edge_or_unknown_anchor"] += 1
            continue
        reason = next((status.get(f, "no_frame") for f in frames if status.get(f) != "ok"), None)
        if reason is None and len({track[f] for f in frames}) != 1:
            reason = "ball_track_changes"
        if reason is None and any(full.get(f) is None for f in range(left + 1, right)):
            reason = "missing_full_output"
        if reason:
            excluded[reason] += 1
            continue
        lo, hi = raw[left], raw[right]
        n = right - left - 1
        cells = dict.fromkeys(CELLS, 0)
        detail = []
        for f in range(left + 1, right):
            t = (f - left) / (right - left)
            lin = tuple(a + (b-a)*t for a, b in zip(lo, hi))
            gt = ref[f][1]
            fm, lm = math.dist(gt, full[f]), math.dist(gt, lin)
            fh, lh = fm <= TOL, lm <= TOL
            cell = ("both" if lh else "full_only") if fh else ("linear_only" if lh else "neither")
            cells[cell] += 1
            detail.append(dict(frame=f, image_id=ref[f][0], reference=gt, full=full[f], linear=lin,
                               full_error_px=fm, linear_error_px=lm, verdict=cell))
        delta = cells["full_only"] - cells["linear_only"]
        row = dict(split=split, clip=clip, left=left, right=right, gap_frames=n,
                   anchor_displacement_px=math.dist(lo, hi), **cells, full_minus_linear_hits=delta)
        rows.append(row)
        direction = "linear_wins" if delta < 0 else "full_wins" if delta > 0 else "tie"
        if n <= 3 and direction not in examples:
            examples[direction] = dict(**row, left_raw=lo, right_raw=hi, interior=detail)
        if (clip, left, right) == EXTRA_WINDOW:
            examples["extra_witness"] = dict(**row, left_raw=lo, right_raw=hi, interior=detail)
    return rows, examples, dict(excluded)


def summary(rows):
    totals = {k: sum(row[k] for row in rows) for k in CELLS}
    return dict(gaps=len(rows), frames=sum(totals.values()), **totals,
                full_hits=totals["both"] + totals["full_only"],
                linear_hits=totals["both"] + totals["linear_only"],
                full_win_gaps=sum(r["full_minus_linear_hits"] > 0 for r in rows),
                tied_gaps=sum(r["full_minus_linear_hits"] == 0 for r in rows),
                linear_win_gaps=sum(r["full_minus_linear_hits"] < 0 for r in rows))


def single_gap_chord(rows):
    single = [r for r in rows if r["gap_frames"] == 1]
    # For a one-frame gap the two raw detections are two frame steps apart.
    return {label: summary(group) for label, group in (
        ("at_most_20_px_per_step", [r for r in single if r["anchor_displacement_px"] / 2 <= 20]),
        ("above_20_px_per_step", [r for r in single if r["anchor_displacement_px"] / 2 > 20]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--paper-root", type=Path, required=True, help="Local root of the manuscript export")
    parser.add_argument("--research-root", type=Path, required=True, help="Local root of the licensed research material")
    parser.add_argument("--out", type=Path, required=True, help="A new or existing directory for the two audit files")
    args = parser.parse_args()
    export = args.paper_root / EXPORT
    bindings = {r["destination"]: r["sha256"] for r in json.loads((export / "reports/source_bindings.json").read_bytes())}
    dev_root = args.research_root / DEV_MEDIA
    dev = {f"SNGS-{int(p.name.split('-')[-1]):03d}": p for p in dev_root.glob("SNGS-*") if p.is_dir()}
    output = dict(protocol="wx0015-natural-gaps-v1", tolerance_px=TOL, opencv=cv2.__version__,
                  source_export=str(export), anchors="raw YOLO26s, nearest bounded endpoints",
                  units="original image pixels", files={}, splits={}, demo={},
                  exploratory_chord_rule="One missing frame. Divide the raw endpoint distance by two frame steps. This secondary split was explored after inspecting the ledger.",
                  supplementary_witness={})
    ledger = []
    for split in DEMO:
        ref, raw, full, hashes, published = read_coordinates(export, split, bindings)
        output["files"].update(hashes)
        clips, split_rows = {}, []
        for clip in sorted(ref):
            folder = dev[clip] if split == "development" else args.research_root / EXT_MEDIA / clip
            info, images, status, track, counts, labels_hash = annotation_map(folder, ref[clip])
            rows, examples, excluded = score_clip(split, clip, ref[clip], raw[clip], full[clip], status, track)
            selected = clip == DEMO[split]
            probe = set()
            if selected:
                for example in examples.values():
                    probe.update(range(example["left"], example["right"] + 1))
            if "extra_witness" in examples:
                witness = examples["extra_witness"]
                probe.update(range(witness["left"], witness["right"] + 1))
                output["supplementary_witness"][clip] = witness
            media = media_check(folder, split, info, images, probe)
            primary = summary([r for r in rows if r["gap_frames"] <= 3])
            clips[clip] = dict(label_file=str(folder / "Labels-GameState.json"), label_sha256=labels_hash,
                               game_id=info.get("game_id"), paper_ref_rows=len(ref[clip]),
                               raw_finite=sum(x is not None for x in raw[clip].values()), raw_frame_states_unknown=len(images)-len(raw[clip]),
                               annotation_frame_states=counts, excluded_runs=excluded, media=media,
                               eligible=summary(rows), short_1_3=primary,
                               single_gap_chord=single_gap_chord(rows))
            if selected:
                output["demo"][clip] = dict(split=split, short_1_3=primary, first_short_examples=examples)
            split_rows.extend(rows)
        assert len(clips) == (10 if split == "development" else 46)
        output["splits"][split] = dict(paper_counts=published, clips=clips, eligible=summary(split_rows),
            single_gap_chord=single_gap_chord(split_rows),
            length_bins={k: summary([r for r in split_rows if lo <= r["gap_frames"] <= hi]) for k, (lo, hi) in BINS.items()})
        ledger.extend(split_rows)
        print(split, "paper", published, "paired", summary(split_rows), flush=True)
    assert set(output["splits"]["development"]["clips"]).isdisjoint(output["splits"]["external46"]["clips"])
    args.out.mkdir(parents=True, exist_ok=True)
    with (args.out / "gap_ledger.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(ledger[0]))
        writer.writeheader()
        writer.writerows(ledger)
    (args.out / "case_audit.json").write_text(json.dumps(output, ensure_ascii=False, indent=1)+"\n", encoding="utf-8")
    for clip, result in output["demo"].items():
        print(clip, result["short_1_3"], {k: (v["left"],v["right"]) for k,v in result["first_short_examples"].items()})


if __name__ == "__main__":
    main()
