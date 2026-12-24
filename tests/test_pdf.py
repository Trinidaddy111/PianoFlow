"""Exercise actual FastAPI routes and Poppler. Substitute only the missing OMR executable."""
import asyncio
import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch
from pathlib import Path
from backend import recognition as rec
from backend.main import app


def blank_pdf():
    objects = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 600]/Resources<<>>>>",
    ]
    data = b"%PDF-1.4\n"
    table = b"xref\n0 4\n0000000000 65535 f \n"
    for i, obj in enumerate(objects, 1):
        table += b"%010d 00000 n \n" % len(data)
        data += b"%d 0 obj\n" % i + obj + b"\nendobj\n"
    return data + table + b"trailer\n<</Root 1 0 R/Size 4>>\nstartxref\n%d\n%%%%EOF\n" % len(data)


async def call(path, data, origin="http://127.0.0.1:8765", mime="application/pdf"):
    response = []
    headers = [(b"host", b"127.0.0.1:8765"), (b"origin", origin.encode()),
               (b"content-type", mime.encode()), (b"x-pianoflow", b"1"),
               (b"content-length", str(len(data)).encode())]
    scope = dict(type="http", asgi={"version":"3.0","spec_version":"2.4"}, scheme="http",
                 http_version="1.1", method="POST", path=path, headers=headers, query_string=b"")
    sent = False
    async def receive():
        nonlocal sent
        if sent:
            await asyncio.Event().wait()
        sent = True
        return {"type":"http.request","body":data,"more_body":False}
    async def send(message):
        response.append(message)
    await asyncio.wait_for(app(scope, receive, send), 30)
    return response[0]["status"], dict(response[0]["headers"]), b"".join(r["body"] for r in response[1:])


class PDFTests(unittest.TestCase):
    @unittest.skipUnless(rec.os.name == "nt", "Windows WinGet layout")
    def test_winget_tools_without_path(self):
        with TemporaryDirectory() as directory, patch.object(Path, "home", return_value=Path(directory)):
            folder = (Path(directory) / "AppData/Local/Microsoft/WinGet/Packages" /
                      "oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe/poppler-26.09.0/Library/bin")
            folder.mkdir(parents=True)
            with patch.object(rec.shutil, "which", return_value=None), patch.dict(rec.os.environ, {"PDFINFO_PATH":"","PDFTOPPM_PATH":""}):
                for name in ("pdfinfo", "pdftoppm"):
                    tool = folder / (name + ".exe")
                    tool.touch()
                    self.assertEqual(rec.executable(name), str(tool))

    def test_bad_inputs(self):
        for body, expected in [(b"wrong",415), (b"",413), (b"x"*(rec.MAX_INPUT+1),413)]:
            self.assertEqual(asyncio.run(call("/api/recognize", body))[0],expected)
        self.assertEqual(asyncio.run(call("/api/recognize",blank_pdf(),mime="text/plain"))[0],415)
        self.assertEqual(asyncio.run(call("/api/recognize",blank_pdf(),origin="https://other.example"))[0],403)

    def test_real_pdf_preview(self):
        status, headers, body=asyncio.run(call("/api/page/1",blank_pdf()))
        self.assertEqual(status,200,body[:100])
        self.assertEqual(headers[b"x-page-count"],b"1")
        self.assertTrue(body.startswith(b"\xff\xd8"))
        self.assertEqual(asyncio.run(call("/api/page/2",blank_pdf()))[0],422)

    def test_missing_engine(self):
        with patch.dict("os.environ",{"AUDIVERIS_PATH":"not-a-path"}):
            status,_,body=asyncio.run(call("/api/recognize",blank_pdf()))
            self.assertEqual(status,503)
            self.assertIn(b"Audiveris",body)

    def test_job_and_cleanup(self):
        score=(Path(__file__).resolve().parents[1]/"examples/Timing-and-ties.musicxml").read_bytes()
        folders=[]
        actual_run=rec.run_tool
        def substitute(cmd,folder,seconds,capture=False):
            if "-export" not in cmd:
                return actual_run(cmd,folder,seconds,capture)
            folders.append(folder)
            self.assertEqual(cmd[-2],"--")
            self.assertEqual(Path(cmd[-1]).read_bytes(),blank_pdf())
            output=Path(cmd[cmd.index("-output")+1])/"score"
            output.mkdir()
            (output/"recognized.musicxml").write_bytes(score)
        with patch.dict("os.environ",{"AUDIVERIS_PATH":str(Path(__file__).resolve())}),patch.object(rec,"run_tool",substitute):
            status,headers,body=asyncio.run(call("/api/recognize",blank_pdf()))
        self.assertEqual(status,200)
        self.assertEqual(headers[b"x-score-extension"],b".musicxml")
        self.assertEqual(body,score)
        self.assertFalse(folders[0].exists())

    def test_busy_and_limits(self):
        with rec.busy:
            self.assertEqual(asyncio.run(call("/api/recognize",blank_pdf()))[0],429)
        with patch.object(rec,"run_tool",return_value=b"Pages: 25"):
            self.assertEqual(asyncio.run(call("/api/recognize",blank_pdf()))[0],422)
        self.assertFalse(rec.busy.locked())


if __name__=="__main__":
    unittest.main()
