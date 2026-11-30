"""Bind licensed local inputs for browser re-scoring; no scores are stored in a .wxclip.

Archive:   python prepare_case.py --clip SNGS-021 SNGS-117 SNGS-118
New case:  python prepare_case.py --clip MY-001 --split study --labels labels.json
           --reference reference.csv --raw detections.csv --full model.csv --media video.mp4

Individual CSVs use the WX0015 headers. Both empty x/y fields are an explicit
detector omission. Missing keys are kept absent. Numbered JPEGs or a constant-rate
MP4 align with one-based label filenames and the label file's frame_rate / seq_length.
MP4 validation uses OpenCV from the existing research environment.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import os
import re
import struct
import sys
import tempfile
from collections import defaultdict
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROLES = {"reference": "reference", "raw": "YOLO26s_coordinates", "full": "BR-26s-Full_coordinates"}
MAGIC = b"WXCLIP01"
CHUNK = 4 * 1024 * 1024


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def identifier(value):
    value = str(value)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", value):
        raise ValueError("Clip IDs and split names must use 1–64 ASCII letters, digits, dots, underscores or hyphens.")
    return value


def clip_id(value):
    value = identifier(value)
    match = re.fullmatch(r"SNGS-(\d+)", value, re.IGNORECASE)
    return f"SNGS-{int(match[1]):03d}" if match else value


def integer(value, name):
    if isinstance(value, bool) or not re.fullmatch(r"[0-9]+", str(value)) or int(value) < 1:
        raise ValueError(f"Invalid {name}: expected a positive integer.")
    return int(value)


def coord(row, x, y):
    values = [row[x], row[y]]
    if values == ["", ""]:
        return None
    if any(value in (None, "") for value in values):
        raise ValueError("Partial CSV coordinate pair.")
    point = [float(value) for value in values]
    if not all(map(math.isfinite, point)):
        raise ValueError("Non-finite CSV coordinate pair.")
    return point


def read_tables(paths):
    tables, hashes = {}, {}
    for role, path in paths.items():
        payload = path.read_bytes()
        hashes[role] = sha(payload)
        keys = ["source_key", "frame_idx"]
        keys += ["image_id", "gt_x_center", "gt_y_center"] if role == "reference" else ["x", "y"]
        reader = csv.DictReader(io.StringIO(payload.decode("utf-8-sig"), newline=""))
        if not set(keys).issubset(reader.fieldnames or []):
            raise ValueError(f"The {role} CSV must include {', '.join(keys)}.")
        table = defaultdict(dict)
        for row in reader:
            clip = clip_id(row["source_key"])
            frame = integer(row["frame_idx"], "CSV frame index")
            if frame in table[clip]:
                raise ValueError(f"Duplicate {role} CSV key for {clip}, frame {frame}.")
            if role == "reference":
                if not row["image_id"]:
                    raise ValueError(f"Missing canonical image ID at {clip}, frame {frame}.")
                value = {"id": row["image_id"], "point": coord(row, "gt_x_center", "gt_y_center")}
            else:
                value = coord(row, "x", "y")
            table[clip][frame] = value
        tables[role] = table
    return tables, hashes


def assert_hash(actual, expected, name):
    if actual != expected:
        raise ValueError(f"{name} digest differs from its registered source binding.")


def finite_pair(box, first, second):
    values = [box.get(first), box.get(second)]
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) for v in values):
        return None
    return values


def frame_from_name(name):
    match = re.fullmatch(r"(\d+)\.jpe?g", name, re.IGNORECASE)
    if not match:
        raise ValueError("Images must use numbered JPEG filenames.")
    return integer(match[1], "image frame number")


def normalized(clip, labels, tables, hashes):
    payload = labels.read_bytes()
    roles = {**hashes, "labels": sha(payload)}
    obj = json.loads(payload)
    info = obj["info"]
    if info.get("name") and clip_id(info["name"]) != clip:
        raise ValueError(f"Label clip identity does not match {clip}.")
    length = integer(info["seq_length"], "seq_length")
    fps = float(info["frame_rate"])
    if not math.isfinite(fps) or fps <= 0:
        raise ValueError("Invalid label frame rate.")
    fps = int(fps) if fps.is_integer() else fps
    by_id, images, dimensions = {}, {}, set()
    for image in obj["images"]:
        frame = frame_from_name(image["file_name"])
        image_id = str(image["image_id"])
        if frame in images or image_id in by_id or frame > length:
            raise ValueError(f"Duplicate or out-of-range label frame in {clip}.")
        by_id[image_id] = frame
        dimensions.add((integer(image["width"], "width"), integer(image["height"], "height")))
        images[frame] = {"id": image_id, "labeled": image.get("is_labeled") is True, "balls": []}
    if len(dimensions) != 1:
        raise ValueError(f"One original frame size is required in {clip}.")
    width, height = dimensions.pop()
    ball_types = [category["id"] for category in obj["categories"] if category["name"].lower() == "ball"]
    if len(ball_types) != 1:
        raise ValueError("Exactly one ball category is required in the label schema.")
    for annotation in obj["annotations"]:
        if annotation.get("category_id") != ball_types[0]:
            continue
        key = str(annotation["image_id"])
        if key not in by_id:
            raise ValueError(f"Ball annotation in {clip} points to a missing image ID.")
        box = annotation.get("bbox_image") or {}
        track = annotation.get("track_id")
        images[by_id[key]]["balls"].append({
            "track": str(track) if track is not None else None,
            "center": finite_pair(box, "x_center", "y_center"), "size": finite_pair(box, "w", "h"),
        })
    for role, table in tables.items():
        if clip not in table:
            raise ValueError(f"The {role} CSV contains no rows for {clip}.")
    clip_tables = {role: table[clip] for role, table in tables.items()}
    for role, table in clip_tables.items():
        if any(frame > length for frame in table):
            raise ValueError(f"The {role} table contains a frame beyond {clip}'s media.")
    frames = []
    for frame in range(1, length + 1):
        entry = {"image": images.get(frame), "reference": clip_tables["reference"].get(frame)}
        for role in ("raw", "full"):
            if frame in clip_tables[role]:
                entry[role] = clip_tables[role][frame]
        frames.append(entry)
    mapping = {"width": width, "height": height, "fps": fps, "length": length, "frameBase": 1, "mediaIndexBase": 0}
    return frames, roles, mapping


def jpeg_dimensions(payload):
    if not payload.startswith(b"\xff\xd8") or not payload.endswith(b"\xff\xd9"):
        raise ValueError("Incomplete JPEG media frame.")
    index = 2
    while index + 4 <= len(payload):
        if payload[index] != 0xff:
            raise ValueError("Invalid JPEG marker.")
        while index < len(payload) and payload[index] == 0xff:
            index += 1
        marker = payload[index]
        size = int.from_bytes(payload[index + 1:index + 3], "big")
        if size < 2 or index + size + 1 > len(payload):
            break
        if marker in (0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf):
            height, width = struct.unpack_from(">HH", payload, index + 4)
            return width, height
        if marker == 0xda:
            break
        index += size + 1
    raise ValueError("Missing JPEG dimensions.")


def media_plan(path, mapping, registered=None):
    width, height, length = (mapping[key] for key in ("width", "height", "length"))
    digest = hashlib.sha256()
    if path.is_dir():
        by_frame = {}
        for file in path.iterdir():
            if file.suffix.lower() not in (".jpg", ".jpeg"):
                continue
            frame = frame_from_name(file.name)
            if frame in by_frame:
                raise ValueError("Duplicate numbered JPEG.")
            by_frame[frame] = file
        if set(by_frame) != set(range(1, length + 1)):
            raise ValueError("Numbered JPEG frame set differs from the declared one-based frame range.")
        paths = [by_frame[frame] for frame in range(1, length + 1)]
        offsets = [0]
        probes = (registered or {}).get("decoded_frame_probes", {})
        for frame, file in enumerate(paths, 1):
            payload = file.read_bytes()
            if jpeg_dimensions(payload) != (width, height):
                raise ValueError(f"Source JPEG dimensions differ at frame {frame}.")
            if str(frame) in probes:
                assert_hash(sha(payload), probes[str(frame)], f"Source JPEG {frame}")
            digest.update(payload)
            offsets.append(offsets[-1] + len(payload))
        return paths, offsets, digest.hexdigest(), "jpeg-sequence"
    if path.suffix.lower() != ".mp4" or not path.is_file():
        raise ValueError("Provide an existing MP4 or a folder of numbered JPEGs.")
    try:
        import cv2
    except ImportError as exc:
        raise ValueError("Use the existing OpenCV research Python to check the MP4 frame mapping.") from exc
    capture = cv2.VideoCapture(str(path))
    try:
        actual = tuple(round(capture.get(key)) for key in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT, cv2.CAP_PROP_FRAME_COUNT))
        if not capture.isOpened() or actual != (width, height, length) or abs(capture.get(cv2.CAP_PROP_FPS) - mapping["fps"]) > 1e-5:
            raise ValueError("MP4 dimensions, frame count or frame rate differ from the labels.")
        # Reject variable timing: frame n must be reachable at its one-based nominal timestamp.
        for frame in range(length):
            if not capture.grab():
                raise ValueError(f"MP4 is missing source frame {frame + 1}.")
            time_ms = capture.get(cv2.CAP_PROP_POS_MSEC)
            if abs(time_ms - frame * 1000 / mapping["fps"]) > 0.5:
                raise ValueError(f"MP4 does not follow the declared constant frame rate at frame {frame + 1}.")
    finally:
        capture.release()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(CHUNK), b""):
            digest.update(chunk)
    if registered:
        assert_hash(digest.hexdigest(), registered["mp4_sha256"], "Source MP4")
    return [path], None, digest.hexdigest(), "mp4"


def publish_private_file(temporary, out, clip, digest):
    """Keep already bound versions usable, including clips currently open in a browser."""
    for name in (f"{clip}.wxclip", f"{clip}.{digest}.wxclip"):
        target = out / name
        try:
            if os.name == "nt":
                os.rename(temporary, target)  # An existing destination fails atomically on Windows.
            else:
                os.link(temporary, target)  # Atomic, no-clobber creation in the same directory.
            return target
        except FileExistsError:
            if target.stat().st_size != temporary.stat().st_size:
                continue
            with target.open("rb") as reader:
                existing = hashlib.sha256()
                for chunk in iter(lambda: reader.read(CHUNK), b""):
                    existing.update(chunk)
            if existing.hexdigest() == digest:
                return target
    raise ValueError("An existing digest-named local file has different bytes. Select another output directory.")


def write_bundle(out, clip, split, frames, roles, mapping, media, registered=None):
    paths, offsets, media_hash, kind = media_plan(media, mapping, registered)
    roles["media"], mapping["kind"] = media_hash, kind
    evidence = encoded(frames)
    header = {"clip": clip, "split": split, "roles": roles, "mapping": mapping,
              "evidenceLength": len(evidence), "evidenceSha256": sha(evidence)}
    if offsets is not None:
        header["offsets"] = offsets
    head_bytes = encoded(header)
    out.mkdir(parents=True, exist_ok=True)
    prefix = MAGIC + struct.pack(">I", len(head_bytes)) + head_bytes + evidence
    file_hash, copied_media = hashlib.sha256(prefix), hashlib.sha256()
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="wb", dir=out, suffix=".partial", delete=False) as writer:
            temporary = Path(writer.name)
            writer.write(prefix)
            for path in paths:
                with path.open("rb") as source:
                    for block in iter(lambda: source.read(CHUNK), b""):
                        copied_media.update(block)
                        file_hash.update(block)
                        writer.write(block)
        assert_hash(copied_media.hexdigest(), media_hash, "Media during copy")
        target = publish_private_file(temporary, out, clip, file_hash.hexdigest())
    finally:
        if temporary:
            temporary.unlink(missing_ok=True)
    print(json.dumps({"file": target.name, "bytes": target.stat().st_size, "digest": file_hash.hexdigest(),
                      "clip": clip, "split": split, "roles": roles, "mapping": mapping}), flush=True)


def archive_cases(args):
    inventory = json.loads(args.inventory.read_bytes())
    export = Path(inventory["source_export"])
    registered = {row["destination"]: row["sha256"] for row in json.loads((export / "reports/source_bindings.json").read_bytes())}
    requested = set(args.clip or [])
    seen = set()
    for split, group in inventory["splits"].items():
        clips = [clip for clip in group["clips"] if args.corpus or clip in requested]
        if not clips:
            continue
        paths = {role: export / "data" / f"{split}_{suffix}.csv" for role, suffix in ROLES.items()}
        tables, hashes = read_tables(paths)
        for role, path in paths.items():
            assert_hash(hashes[role], registered[f"data/{path.name}"], path.name)
            assert_hash(hashes[role], inventory["files"][path.name], path.name)
        for clip in clips:
            source = group["clips"][clip]
            frames, roles, mapping = normalized(clip, Path(source["label_file"]), tables, hashes)
            assert_hash(roles["labels"], source["label_sha256"], "Original label file")
            if args.corpus:
                print(encoded({"clip": clip, "split": split, "frames": frames, "roles": roles}).decode("utf-8"), flush=True)
            else:
                write_bundle(args.out, clip, split, frames, roles, mapping, Path(source["media"]["path"]), source["media"])
            seen.add(clip)
    if requested - seen:
        raise ValueError("Clip ID absent from the registered archive: " + ", ".join(sorted(requested - seen)))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--clip", nargs="+", type=clip_id)
    parser.add_argument("--out", type=Path, default=HERE / "local", help="Private local output folder")
    parser.add_argument("--inventory", type=Path, default=HERE / "case_audit.json")
    parser.add_argument("--corpus", action="store_true", help="Stream normalized evidence to the local corpus verifier; no media copied")
    parser.add_argument("--split", type=identifier)
    for key in ("labels", "reference", "raw", "full", "media"):
        parser.add_argument(f"--{key}", type=Path)
    args = parser.parse_args()
    if not args.corpus:
        destination = args.out.resolve()
        for exposed in (HERE.parents[1] / "public", HERE.parents[1] / "samples"):
            if destination.is_relative_to(exposed.resolve()):
                parser.error("Choose a private output folder outside public/ and samples/, which are served by the app.")
    explicit = ["split", "labels", "reference", "raw", "full", "media"]
    if any(getattr(args, role) for role in explicit):
        missing = [role for role in explicit if not getattr(args, role)]
        if missing:
            parser.error("Missing licensed case inputs: " + ", ".join(missing))
        if args.corpus or not args.clip or len(args.clip) != 1:
            parser.error("Explicit source roles require exactly one --clip.")
        clip = args.clip[0]
        tables, hashes = read_tables({role: getattr(args, role) for role in ROLES})
        frames, roles, mapping = normalized(clip, args.labels, tables, hashes)
        write_bundle(args.out, clip, args.split, frames, roles, mapping, args.media)
    elif args.corpus or args.clip:
        archive_cases(args)
    else:
        parser.error("Select one or more --clip IDs, or use --corpus for the independent local audit.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError) as error:
        sys.exit(f"Case preparation failed: {error}")
