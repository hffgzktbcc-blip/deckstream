#!/usr/bin/env python3
"""Tests for scripts/check_public_docs.py.

Builds throwaway git repositories so the real diff logic runs, with no network.
Run: python3 scripts/test_check_public_docs.py
"""
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "check_public_docs.py")


def git(repo, *args):
    subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True)


def make_repo(files):
    """A repo with one base commit and one head commit changing `files`."""
    tmp = tempfile.TemporaryDirectory()
    repo = tmp.name
    git(repo, "init", "-q")
    git(repo, "config", "user.email", "test@example.com")
    git(repo, "config", "user.name", "test")
    with open(os.path.join(repo, "base.txt"), "w", encoding="utf-8") as f:
        f.write("base\n")
    git(repo, "add", "base.txt")
    git(repo, "commit", "-q", "-m", "base")
    base = subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip()
    for name, text in files.items():
        path = os.path.join(repo, name)
        os.makedirs(os.path.dirname(path), exist_ok=True) if os.path.dirname(path) else None
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "head")
    head = subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip()
    return tmp, repo, base, head


def run_check(repo, base, head, body="", author="someone"):
    env = dict(os.environ)
    env.update(
        GITHUB_REPOSITORY="hffgzktbcc-blip/deckstream",
        DOCS_BASE_SHA=base,
        DOCS_HEAD_SHA=head,
        PR_BODY=body,
        PR_AUTHOR=author,
    )
    return subprocess.run(
        [sys.executable, SCRIPT], cwd=repo, env=env, capture_output=True, text=True
    )


class PublicDocsCheck(unittest.TestCase):
    def test_human_source_change_without_docs_fails(self):
        tmp, repo, base, head = make_repo({"daemon/demand_gate.py": "x = 1\n"})
        with tmp:
            result = run_check(repo, base, head)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("Public source changed without", result.stdout)

    def test_human_source_change_with_docs_none_passes(self):
        tmp, repo, base, head = make_repo({"daemon/demand_gate.py": "x = 1\n"})
        with tmp:
            result = run_check(repo, base, head, body="Docs: none — internal refactor, no user-visible change")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Author explained why no public docs changed", result.stdout)

    def test_dependabot_source_change_without_docs_passes(self):
        tmp, repo, base, head = make_repo({"decky/package.json": "{}\n", "api/x.js": "y\n"})
        with tmp:
            result = run_check(repo, base, head, author="dependabot[bot]")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Dependabot dependency update", result.stdout)

    def test_other_bot_still_needs_docs(self):
        tmp, repo, base, head = make_repo({"daemon/x.py": "x = 1\n"})
        with tmp:
            result = run_check(repo, base, head, author="renovate[bot]")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)

    def test_docs_change_passes_for_a_human(self):
        tmp, repo, base, head = make_repo(
            {"daemon/x.py": "x = 1\n", "CHANGELOG.md": "- fixed\n"}
        )
        with tmp:
            result = run_check(repo, base, head)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_phone_companion_file_without_docs_fails(self):
        tmp, repo, base, head = make_repo({"index.html": "<html></html>\n"})
        with tmp:
            result = run_check(repo, base, head)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("Public source changed without", result.stdout)

    def test_phone_companion_file_with_docs_none_passes(self):
        tmp, repo, base, head = make_repo({"sw.js": "// worker\n"})
        with tmp:
            result = run_check(
                repo, base, head,
                body="Docs: none — no user-visible change, cache name only",
            )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_phone_companion_file_with_readme_passes(self):
        tmp, repo, base, head = make_repo(
            {"manifest.webmanifest": "{}\n", "README.md": "- phone app\n"}
        )
        with tmp:
            result = run_check(repo, base, head)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
