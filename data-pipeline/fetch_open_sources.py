#!/usr/bin/env python3
"""
Download open-licensed lexical datasets for IELTS FLOW Phase 2 data pipeline.
Sources & Licenses (see docs/DATA_LICENSES.md):
  - open-dict-data/ipa-dict (en_UK, en_US): MIT / CC BY-SA 4.0
  - openlanguageprofiles/olp-en-cefrj (CEFR-J 1.5 + Octanove C1/C2): CC BY-SA 4.0
  - NGSL 1.2 / NAWL 1.0 (Browne, Culligan & Phillips): CC BY-SA 4.0
  - Free Vietnamese Dictionary Project (Ho Ngoc Duc anhviet109K): GNU FDL / Open Dictionary
"""
from __future__ import annotations

import pathlib
import urllib.request
import urllib.error

RAW_DIR = pathlib.Path(__file__).resolve().parent / "raw"

SOURCES = {
    "en_UK.txt": [
        "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_UK.txt",
    ],
    "en_US.txt": [
        "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_US.txt",
    ],
    "cefrj-vocabulary-profile-1.5.csv": [
        "https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-vocabulary-profile-1.5.csv",
    ],
    "octanove-vocabulary-profile-c1c2-1.0.csv": [
        "https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/octanove-vocabulary-profile-c1c2-1.0.csv",
    ],
    "NAWL-1.0.csv": [
        "https://raw.githubusercontent.com/koba-ninkigumi/ngsl/master/NAWL-1.0.csv",
    ],
    "NGSL-Spoken_1.2_en.csv": [
        "https://raw.githubusercontent.com/koba-ninkigumi/ngsl/master/NGSL-Spoken_1.2_en.csv",
    ],
    "anhviet109K.txt": [
        "https://raw.githubusercontent.com/yenthanh132/avdict-database-sqlite-converter/master/anhviet109K.txt",
    ],
}


def download_file(filename: str, urls: list[str]) -> pathlib.Path:
    dest = RAW_DIR / filename
    if dest.exists() and dest.stat().st_size > 1000:
        print(f"[cached] {filename} ({dest.stat().st_size:,} bytes)")
        return dest
    last_err: Exception | None = None
    for url in urls:
        try:
            print(f"[fetch]  {filename} <- {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "IELTS-Flow-DataPipeline/1.0"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
            if len(data) < 200:
                raise RuntimeError(f"Unexpectedly small download ({len(data)} bytes)")
            dest.write_bytes(data)
            print(f"[ok]     {filename} ({len(data):,} bytes)")
            return dest
        except Exception as exc:
            last_err = exc
            print(f"[warn]   failed {url}: {exc}")
    raise RuntimeError(f"Could not download {filename}: {last_err}")


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for name, urls in SOURCES.items():
        download_file(name, urls)
    print("All open-licensed source datasets ready in:", RAW_DIR)


if __name__ == "__main__":
    main()
