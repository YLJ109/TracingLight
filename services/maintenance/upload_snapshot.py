"""Offline backup, verification and isolated restore of local TracingLight uploads."""
import argparse
import hashlib
import json
import os
import shutil
import stat
from contextlib import nullcontext
from pathlib import Path, PureWindowsPath

ROOT = Path(__file__).resolve().parents[2]
LAYOUT = {"uploads": "public/uploads", "assignment-attachments": "data/assignment-attachments"}


def is_directory(path):
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Symlinks and reparse points are not supported")
    if stat.S_ISDIR(info.st_mode):
        return True
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError("Only regular files without hard links are supported")
    return False


def directory(path):
    path = path.absolute()
    if ".." in path.parts:
        raise ValueError("Parent traversal is not supported")
    for part in [*reversed(path.parents), path]:
        if not is_directory(part):
            raise ValueError("Expected a directory")
    return path.resolve(strict=True)


def check_name(name):
    reserved = os.path.isreserved(name) if hasattr(os.path, "isreserved") else PureWindowsPath(name).is_reserved()
    if not name or name.endswith((" ", ".")) or reserved or ":" in name or "\\" in name:
        raise ValueError("Unsafe filename")


def output_path(path, sources):
    check_name(path.name)
    target = directory(path.parent) / path.name
    if any(part.casefold() == "public" for part in target.parts):
        raise ValueError("Keep private content outside the public directory")
    if any(target == source or source in target.parents for source in sources):
        raise ValueError("Output must be outside all sources")
    return target


def hash_file(source, target=None):
    digest = hashlib.sha256()
    size = 0
    with source.open("rb") as stream, (target.open("xb") if target else nullcontext()) as copied:
        while chunk := stream.read(1024 * 1024):
            size += len(chunk)
            digest.update(chunk)
            if copied:
                copied.write(chunk)
    return digest.hexdigest(), size


def inventory(roots, output=None):
    """Use only names observed on disk. Never interpret a manifest entry as a path."""
    entries = []

    def visit(source, relative):
        target = output / relative if output else None
        if is_directory(source):
            if target:
                target.mkdir(parents=True, mode=0o700)
            entries.append({"directory": relative.as_posix()})
            for child in sorted(source.iterdir(), key=lambda item: item.name):
                check_name(child.name)
                visit(child, relative / child.name)
            return
        digest, size = hash_file(source, target)
        entries.append({"file": relative.as_posix(), "bytes": size, "sha256": digest})

    for name, source in roots.items():
        visit(source, Path(name))
    return entries


def manifest(entries):
    return json.dumps({"version": 1, "entries": entries}, sort_keys=True, indent=2).encode("utf-8")


def verify(snapshot, expected):
    snapshot = directory(snapshot)
    if {item.name for item in snapshot.iterdir()} != {*LAYOUT, "manifest.json"}:
        raise ValueError("Invalid snapshot layout")
    listing = snapshot / "manifest.json"
    if is_directory(listing):
        raise ValueError("Invalid manifest")
    if hash_file(listing)[0] != expected:
        raise ValueError("Manifest SHA-256 mismatch")
    roots = {name: directory(snapshot / name) for name in LAYOUT}
    entries = inventory(roots)
    if hashlib.sha256(manifest(entries)).hexdigest() != expected:
        raise ValueError("Snapshot files differ from the manifest")
    return entries


def backup(uploads, attachments, output):
    uploads, attachments = directory(uploads), directory(attachments)
    if uploads == attachments or uploads in attachments.parents or attachments in uploads.parents:
        raise ValueError("Uploads and private attachments must be separate directories")
    roots = {"uploads": uploads, "assignment-attachments": attachments}
    output = output_path(output, roots.values())
    output.mkdir(mode=0o700)
    try:
        listing = manifest(inventory(roots, output))
        with (output / "manifest.json").open("xb") as stream:
            stream.write(listing)
        digest = hashlib.sha256(listing).hexdigest()
        return digest, verify(output, digest)
    except BaseException:
        shutil.rmtree(output)
        raise


def restore(snapshot, expected, output):
    snapshot = directory(snapshot)
    output = output_path(output, [snapshot])
    entries = verify(snapshot, expected)
    output.mkdir(mode=0o700)
    try:
        inventory({path: snapshot / name for name, path in LAYOUT.items()}, output)
        if inventory({name: output / path for name, path in LAYOUT.items()}) != entries:
            raise ValueError("Restored files differ from snapshot")
        return entries
    except BaseException:
        shutil.rmtree(output)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("backup")
    create.add_argument("--uploads", type=Path, default=ROOT / "public/uploads")
    create.add_argument("--attachments", type=Path,
                        default=ROOT / (os.environ.get("ASSIGNMENT_ATTACHMENT_DIR") or "data/assignment-attachments"))
    create.add_argument("--output", required=True, type=Path)
    for action in ("verify", "restore"):
        command = commands.add_parser(action)
        command.add_argument("--snapshot", required=True, type=Path)
        command.add_argument("--sha256", required=True, help="Trusted manifest SHA-256 from backup")
        if action == "restore":
            command.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.command == "backup":
            digest, entries = backup(args.uploads, args.attachments, args.output)
        else:
            digest = args.sha256
            if args.command == "verify":
                entries = verify(args.snapshot, digest)
            else:
                entries = restore(args.snapshot, digest, args.output)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{args.command} failed: {exc}\n")
    print(json.dumps({"manifest_sha256": digest, "files": sum("file" in item for item in entries),
                      "bytes": sum(item.get("bytes", 0) for item in entries)}))


if __name__ == "__main__":
    main()
