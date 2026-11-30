"""Build the distributable app from an explicit list of runtime files and issued records."""
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

CASE = Path(__file__).resolve().parent
ROOT = CASE.parents[1]
OUT = ROOT / "acceptance/wx0015"
ARCHIVE = OUT / "LivingPaper-WX0015.zip"
PUBLIC = """
app.js football-library.js services.js store.js index.html styles.css football.css football-player.css
core/canonical.js core/expr.js core/model.js core/pkg.js core/records.js core/templates.js
core/football.js core/football-records.js core/wx0015-natural-gaps-v1.js
ui/chart.js ui/desk.js ui/dom.js ui/editor.js ui/experiment.js ui/home.js ui/lineage.js ui/network.js ui/reader.js
ui/verifyview.js ui/football-common.js ui/football-player.js ui/football-studio.js ui/football-work.js
wx0015.lpaper.json
""".split()
WORKS = ["01-author-work", "02-reader-finding", "03-independent-replay",
         "04-cross-video-not-reproduced", "05-post-hoc-positive"]


def local_bytes(source):
    if source.is_symlink() or not source.resolve(strict=True).is_relative_to(ROOT):
        raise ValueError(f"Unexpected release input: {source.name}")
    return source.read_bytes()


def contents():
    entries = {
        "README.md": local_bytes(CASE / "RELEASE_README.md"),
        "server.mjs": local_bytes(ROOT / "server.mjs"),
        "package.json": b'{"name":"living-paper-wx0015","private":true,"type":"module","scripts":{"start":"node server.mjs"}}\n',
        "cases/wx0015/prepare_case.py": local_bytes(CASE / "prepare_case.py"),
        "samples/index.json": local_bytes(ROOT / "samples/index.json"),
    }
    for name in PUBLIC:
        entries[f"public/{name}"] = local_bytes(ROOT / "public" / name)
    for sample in json.loads(entries["samples/index.json"]):
        name = sample["file"]
        if not re.fullmatch(r"[a-z0-9.-]+\.lpaper\.json", name):
            raise ValueError("Unexpected sample name in library")
        entries[f"samples/{name}"] = local_bytes(ROOT / "samples" / name)
    for name in WORKS:
        filename = f"{name}.lpaper.json"
        entries[f"works/{filename}"] = local_bytes(OUT / filename)
    if entries["public/wx0015.lpaper.json"] != entries["works/01-author-work.lpaper.json"]:
        raise ValueError("The featured edition and author export differ. Build from one published relay.")
    return entries


def build():
    entries = contents()
    with tempfile.NamedTemporaryFile(dir=OUT, suffix=".zip", delete=False) as staged:
        temporary = Path(staged.name)
    try:
        with ZipFile(temporary, "w") as archive:
            for name, data in sorted(entries.items()):
                info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
        os.replace(temporary, ARCHIVE)
    finally:
        temporary.unlink(missing_ok=True)
    digest = hashlib.sha256(ARCHIVE.read_bytes()).hexdigest()
    print(f"{ARCHIVE.name} | {len(entries)} files | {ARCHIVE.stat().st_size} bytes | SHA-256 {digest}")


if __name__ == "__main__":
    build()
