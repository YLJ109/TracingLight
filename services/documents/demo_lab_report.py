"""Generate a modest, synthetic lab-report .docx for demo assignment submissions.

Reads a JSON object from stdin with the report structure and writes a .docx to stdout.
Content is generated from the caller-provided experiment metadata (no real student data).
Used by the demo seed only; kept small and bounded for reproducible browser previews.
"""
import io
import json
import sys

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt


def build(payload: dict) -> bytes:
    doc = Document()
    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("实  验  报  告")
    run.bold = True
    run.font.size = Pt(20)

    meta = doc.add_paragraph()
    meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
    meta.add_run(
        f"课程：{payload.get('course', '')}    实验：{payload.get('title', '')}"
    )
    info = doc.add_paragraph()
    info.alignment = WD_ALIGN_PARAGRAPH.CENTER
    info.add_run(f"学生：{payload.get('student', '')}    学号：{payload.get('student_id', '')}")

    sections = payload.get("sections") or []
    for item in sections:
        heading = str(item.get("heading") or "").strip()
        body = str(item.get("body") or "").strip()
        if heading:
            doc.add_paragraph(heading, style="Heading 2")
        for line in body.splitlines():
            line = line.strip()
            if line:
                doc.add_paragraph(line)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def main():
    try:
        raw = sys.stdin.buffer.read(2 * 1024 * 1024)
        payload = json.loads(raw.decode("utf-8"))
        data = build(payload)
        sys.stdout.buffer.write(data)
    except Exception as exc:  # noqa: BLE001
        sys.stderr.write(str(exc)[:200])
        sys.exit(1)


if __name__ == "__main__":
    main()
