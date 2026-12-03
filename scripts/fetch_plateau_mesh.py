#!/usr/bin/env python3
"""Selectively list and download a single PLATEAU 3rd-order mesh (e.g. 53393593)
from an official G-Spatial / Re:Earth ZIP archive using HTTP Range requests,
without downloading the full ~1 GB ward archive.

Usage:
    python3 scripts/fetch_plateau_mesh.py list <zip_url> [filter_substr ...]
    python3 scripts/fetch_plateau_mesh.py download <zip_url> <out_dir> <filter_substr ...>
"""

import io
import os
import sys
import urllib.request
import zipfile
from pathlib import Path


class HTTPRangeFile(io.RawIOBase):
    """Seekable read-only file-like object backed by HTTP Range requests."""

    def __init__(self, url: str, chunk_cache_bytes: int = 262144):
        self.url = url
        self.pos = 0
        req = urllib.request.Request(url, method="HEAD")
        with urllib.request.urlopen(req, timeout=30) as resp:
            self.size = int(resp.headers["Content-Length"])
        self._buf_start = 0
        self._buf = b""
        self._chunk = chunk_cache_bytes

    def readable(self):
        return True

    def seekable(self):
        return True

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        if whence == io.SEEK_SET:
            self.pos = offset
        elif whence == io.SEEK_CUR:
            self.pos += offset
        elif whence == io.SEEK_END:
            self.pos = self.size + offset
        self.pos = max(0, min(self.pos, self.size))
        return self.pos

    def tell(self) -> int:
        return self.pos

    def read(self, size: int = -1) -> bytes:
        if self.pos >= self.size:
            return b""
        if size is None or size < 0:
            size = self.size - self.pos
        end = min(self.size, self.pos + size)
        need = end - self.pos
        if need <= 0:
            return b""

        # Serve from small read-ahead cache when possible (great for ZIP central directory)
        if self._buf_start <= self.pos and end <= self._buf_start + len(self._buf):
            rel = self.pos - self._buf_start
            data = self._buf[rel : rel + need]
            self.pos = end
            return data

        fetch_end = min(self.size, max(end, self.pos + self._chunk))
        req = urllib.request.Request(
            self.url, headers={"Range": f"bytes={self.pos}-{fetch_end - 1}"}
        )
        with urllib.request.urlopen(req, timeout=120) as resp:
            chunk = resp.read()
        self._buf_start = self.pos
        self._buf = chunk
        data = chunk[:need]
        self.pos += len(data)
        return data


def matches(name: str, filters: list[str]) -> bool:
    if not filters:
        return True
    return any(f in name for f in filters)


def cmd_list(url: str, filters: list[str]):
    rf = HTTPRangeFile(url)
    with zipfile.ZipFile(rf, "r") as zf:
        infos = [i for i in zf.infolist() if not i.is_dir() and matches(i.filename, filters)]
        total_comp = sum(i.compress_size for i in infos)
        print(f"Matched {len(infos)} files (compressed total: {total_comp / 1048576:.2f} MB):")
        for info in infos[:120]:
            print(f"  {info.compress_size / 1024:8.1f} KB | {info.filename}")
        if len(infos) > 120:
            print(f"  ... ({len(infos) - 120} more)")


def cmd_download(url: str, out_dir: str, filters: list[str]):
    out_root = Path(out_dir)
    out_root.mkdir(parents=True, exist_ok=True)
    rf = HTTPRangeFile(url, chunk_cache_bytes=1048576)
    with zipfile.ZipFile(rf, "r") as zf:
        infos = [i for i in zf.infolist() if not i.is_dir() and matches(i.filename, filters)]
        total_comp = sum(i.compress_size for i in infos)
        print(f"Downloading {len(infos)} files ({total_comp / 1048576:.2f} MB compressed) to {out_root}...")
        for idx, info in enumerate(infos, 1):
            dest = out_root / info.filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.exists() and dest.stat().st_size == info.file_size:
                print(f"  [{idx}/{len(infos)}] skip (exists) {info.filename}")
                continue
            with zf.open(info, "r") as src, open(dest, "wb") as dst:
                while True:
                    buf = src.read(262144)
                    if not buf:
                        break
                    dst.write(buf)
            print(f"  [{idx}/{len(infos)}] saved {info.filename} ({info.file_size / 1024:.1f} KB)")


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    cmd = sys.argv[1]
    url = sys.argv[2]
    if cmd == "list":
        cmd_list(url, sys.argv[3:])
    elif cmd == "download":
        if len(sys.argv) < 5:
            print("Usage: download <zip_url> <out_dir> <filter_substr ...>")
            sys.exit(1)
        cmd_download(url, sys.argv[3], sys.argv[4:])
    else:
        print(f"Unknown command: {cmd}")
        sys.exit(1)


if __name__ == "__main__":
    main()
