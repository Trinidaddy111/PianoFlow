"""One local PDF job at a time. Never accept executable names or file paths from clients."""
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock

MAX_INPUT = 15 * 1024 * 1024
MAX_OUTPUT = 8 * 1024 * 1024
MAX_PAGES = 24
busy = Lock()


class Problem(Exception):
    def __init__(self, message, status=422):
        super().__init__(message)
        self.status = status


def winget_poppler(name):
    """Check WinGet's extracted package even when this shell predates installation."""
    local = Path.home() / "AppData/Local"
    programs = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
    for root in (local / "Microsoft/WinGet", programs / "WinGet"):
        packages = root / "Packages"
        for package in sorted(packages.glob("oschwartz10612.Poppler_*"), reverse=True):
            for folder in [*sorted(package.glob("poppler-*"), reverse=True), package]:
                path = folder / "Library" / "bin" / (name + ".exe")
                if path.is_file():
                    return str(path)
        link = root / "Links" / (name + ".exe")
        if link.is_file():
            return str(link.resolve())
    return None


def executable(name):
    override = os.getenv("AUDIVERIS_PATH" if name == "audiveris" else name.upper() + "_PATH")
    if override:
        candidate = Path(override)
        return str(candidate) if candidate.is_absolute() and candidate.is_file() else None
    if os.name == "nt" and name in ("pdfinfo", "pdftoppm"):
        installed = winget_poppler(name)
        if installed:
            return installed
    found = shutil.which(name)
    if found:
        return str(Path(found).resolve())
    if os.name == "nt":
        programs = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        if name == "audiveris":
            for base in (programs, Path.home() / "AppData/Local/Programs", Path.home() / "AppData/Local"):
                for path in (base / "Audiveris/Audiveris.exe", base / "Audiveris/bin/Audiveris.exe"):
                    if path.is_file():
                        return str(path)
        else:
            # Find the bundled Poppler tools when started outside the development terminal.
            for pattern in ("WindowsApps/OpenAI.CodexPrimaryRuntime*/dependencies/native/poppler/Library/bin/",
                            "poppler*/Library/bin/"):
                try:
                    for path in programs.glob(pattern + name + ".exe"):
                        if path.is_file():
                            return str(path)
                except OSError:
                    continue
    return None


def capabilities():
    return {name: bool(executable(name)) for name in ("audiveris", "pdfinfo", "pdftoppm")}


def run_tool(cmd, folder, seconds, capture=False):
    try:
        result = subprocess.run(cmd, cwd=folder, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=seconds,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise Problem("Processing timed out. Export fewer pages and try again.", 504) from None
    except OSError:
        raise Problem("A local PDF tool could not start. Check the setup and restart PianoFlow.", 503) from None
    if result.returncode:
        raise Problem("The PDF tool could not process this file. Try a clear, unlocked piano score.")
    return result.stdout


def page_count(pdf):
    tool = executable("pdfinfo")
    if not tool:
        raise Problem("PDF validation needs Poppler. Run SetupPDF.cmd.", 503)
    raw = run_tool([tool, str(pdf)], pdf.parent, 12, True)
    pages = re.search(rb"(?m)^Pages:\s+(\d+)", raw)
    if not pages or re.search(rb"(?m)^Encrypted:\s+yes", raw):
        raise Problem("Choose an unlocked PDF with a readable page count.")
    count = int(pages[1])
    if not 1 <= count <= MAX_PAGES:
        raise Problem(f"Choose between 1 and {MAX_PAGES} PDF pages.")
    return count


def transcribe(pdf):
    tool = executable("audiveris")
    if not tool:
        raise Problem("Audiveris is missing. Run SetupPDF.cmd and restart PianoFlow.", 503)
    output = pdf.parent / "export"
    output.mkdir()
    run_tool([tool, "-batch", "-export", "-output", str(output), "--", str(pdf)], pdf.parent, 240)
    scores = [p for p in output.rglob("*") if p.suffix.lower() in (".mxl", ".musicxml", ".xml")
              and p.is_file() and p.resolve().is_relative_to(output.resolve()) and not p.is_symlink()]
    if not scores:
        raise Problem("Audiveris found no playable score. Try a higher quality scan or import MusicXML.")
    if len(scores) != 1:
        raise Problem("Audiveris found multiple scores. Split the PDF and import one piece at a time.")
    score = scores[0]
    if not 0 < score.stat().st_size <= MAX_OUTPUT:
        raise Problem("The recognized score is empty or exceeds 8 MiB. Try fewer pages.")
    return score.read_bytes(), score.suffix.lower()


def process(data, page=None):
    if not data or len(data) > MAX_INPUT:
        raise Problem("Choose a nonempty PDF up to 15 MiB.", 413)
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-4096:]:
        raise Problem("The file does not look like a complete PDF.", 415)
    if not busy.acquire(blocking=False):
        raise Problem("Another PDF job is running. Please wait for it to finish.", 429)
    try:
        with TemporaryDirectory(prefix="pianoflow-") as folder:
            pdf = Path(folder) / "score.pdf"
            pdf.write_bytes(data)
            count = page_count(pdf)
            if page is None:
                contents, extension = transcribe(pdf)
                return contents, extension, count
            if not 1 <= page <= count:
                raise Problem("Page outside the PDF.")
            rasterizer = executable("pdftoppm")
            if not rasterizer:
                raise Problem("Page preview needs Poppler. Run SetupPDF.cmd.", 503)
            target = pdf.parent / "preview"
            run_tool([rasterizer, "-f", str(page), "-l", str(page), "-singlefile", "-scale-to", "1800",
                      "-jpeg", str(pdf), str(target)], pdf.parent, 20)
            return target.with_suffix(".jpg").read_bytes(), ".jpg", count
    finally:
        busy.release()

