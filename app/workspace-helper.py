"""File actions executed inside the isolated project workspace."""

import json
import os
import pathlib
import sys
import tempfile

ROOT = pathlib.Path("/workspace")
LIMIT = 48_000

def main():
    request = json.load(sys.stdin)
    target = (ROOT / request["path"]).resolve()
    if not target.is_relative_to(ROOT):
        raise ValueError("Path must stay within the project.")
    action = request["action"]

    if action == "list":
        result = []
        with os.scandir(target) as entries:
            for index, entry in enumerate(entries):
                if index == 200:
                    break
                result.append({"name": entry.name, "directory": entry.is_dir(follow_symlinks=False)})
        print(json.dumps(result, ensure_ascii=False))
    elif action == "read":
        if not target.is_file():
            raise ValueError("Select a regular text file.")
        with target.open("rb") as file:
            data = file.read(LIMIT + 1)
        if b"\x00" in data:
            raise ValueError("Select a text file.")
        print(data[:LIMIT].decode("utf-8", errors="replace"), end="")
        if len(data) > LIMIT:
            print("\n…")
    elif action == "write":
        content = request["text"].encode("utf-8")
        if target.exists() and not target.is_file():
            raise ValueError("Select a regular text file.")
        # Atomic replacement also avoids changing other hard links to an existing file.
        fd, draft = tempfile.mkstemp(prefix=".harness-", dir=target.parent)
        try:
            with os.fdopen(fd, "wb") as file:
                file.write(content)
            if target.is_file():
                os.chmod(draft, target.stat().st_mode & 0o777)
            os.replace(draft, target)
        finally:
            pathlib.Path(draft).unlink(missing_ok=True)
        print(f"Saved {target.relative_to(ROOT)} ({len(content)} bytes).")
    else:
        raise ValueError("Unknown file action.")

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
