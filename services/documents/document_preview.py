"""Extract a bounded, text-only outline from OOXML documents read from stdin.

Usage: python document_preview.py <pptx|docx>
  pptx -> {"slides":[{"index":1,"texts":["..."]}], "error"?: "..."}
  docx -> {"texts":["paragraph..."], "error"?: "..."}

No macros, no external relationships, no formula evaluation. Hard size caps keep
untrusted uploads from exhausting memory. Used both as a graceful text preview fallback
and as AI-grading input for Word documents (which the browser cannot hand to the model).
"""
import io
import json
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

MAX_FILE = 20 * 1024 * 1024
MAX_ENTRIES = 4000
MAX_TEXT = 40000
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'


def _read_xml(archive, name):
    if archive.getinfo(name).file_size > 4 * 1024 * 1024:
        raise ValueError('XML too large')
    return _safe_xml(archive.read(name))


def extract_xlsx(blob):
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        names = archive.namelist()
        if len(names) > MAX_ENTRIES:
            raise ValueError('too many entries')
        shared = []
        if 'xl/sharedStrings.xml' in names:
            shared = [''.join(t.text or '' for t in item.iter(S+'t'))
                      for item in _read_xml(archive, 'xl/sharedStrings.xml').iter(S+'si')]
        sheets = []
        total = 0
        for path in sorted((p for p in names if re.fullmatch(r'xl/worksheets/sheet\d+\.xml', p)),
                           key=lambda p: int(re.search(r'(\d+)\.xml$', p)[1]))[:20]:
            rows = []
            for row in _read_xml(archive, path).iter(S+'row'):
                cells = []
                for cell in row.findall(S+'c')[:30]:
                    value = cell.findtext(S+'v', '')
                    kind = cell.get('t')
                    if kind == 's' and value.isdecimal() and int(value) < len(shared):
                        value = shared[int(value)]
                    elif kind == 'inlineStr':
                        value = ''.join(t.text or '' for t in cell.iter(S+'t'))
                    elif kind == 'b':
                        value = 'TRUE' if value == '1' else 'FALSE'
                    value = value[:1000]
                    if value:
                        cells.append({'address': cell.get('r', ''), 'value': value})
                        total += len(value)
                if cells:
                    rows.append(cells)
                if len(rows) >= 100 or total >= MAX_TEXT:
                    break
            sheets.append({'index': len(sheets)+1, 'rows': rows})
            if total >= MAX_TEXT:
                break
        return {'sheets': sheets}


def _safe_xml(data: bytes):
    text = data.decode('utf-8-sig')
    if '\x00' in text or '<!' in text or text.count('<') > 300000:
        raise ValueError('unsupported xml')
    return ET.fromstring(text)


def slide_key(name: str):
    m = re.match(r'ppt/slides/slide(\d+)\.xml$', name)
    return int(m.group(1)) if m else None


def extract_pptx(blob: bytes):
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        names = z.namelist()
        if len(names) > MAX_ENTRIES:
            raise ValueError('too many entries')
        slides = []
        total = 0
        for name in sorted(names, key=lambda n: (slide_key(n) or 0)):
            idx = slide_key(name)
            if idx is None:
                continue
            root = _read_xml(z, name)
            texts = []
            for node in root.iter('{%s}t' % A):
                value = (node.text or '').strip()
                if value:
                    texts.append(value)
                    total += len(value)
                    if total > MAX_TEXT:
                        break
            if total > MAX_TEXT:
                break
            slides.append({'index': idx, 'texts': texts})
        return {'slides': slides}


def extract_docx(blob: bytes, coursework: bool = False):
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        names = z.namelist()
        if len(names) > MAX_ENTRIES:
            raise ValueError('too many entries')
        if 'word/document.xml' not in names:
            raise ValueError('not a docx')
        root = _read_xml(z, 'word/document.xml')
        texts = []
        blocks = []
        total = 0
        # Some coursework exports store PNGs as long base64 runs in the answer.
        # Budget these separately so they cannot displace later questions.
        text_limit = 180000 if coursework else MAX_TEXT
        image_budget = 900000

        def reserve_image(match):
            nonlocal image_budget
            size = len(match[0])
            if size > image_budget:
                return '（图片较大，请查看作业原件）'
            image_budget -= size
            return match[0]
        # 识别实验报告常见小标题（一、二、… / 实验目的 / 实验结果与分析 等）作为分级标题。
        heading_re = re.compile(r'^(?:[一二三四五六七八九十]+[、.．]|\d+[、.．]|实验[目的原理仪器内容步骤结果分析心得结]+)')
        word = f'{{{W}}}'

        def paragraph_text(para):
            nonlocal total
            if total >= text_limit:
                return ''
            raw = ''.join('\n' if node.tag in (word + 'br', word + 'cr') else node.text or ''
                          for node in para.iter() if node.tag == word + 't' or
                          (coursework and node.tag in (word + 'br', word + 'cr'))).strip()
            before = image_budget
            if coursework:
                raw = re.sub(r'iVBORw0KGgo[A-Za-z0-9+/]{64,}={0,2}', reserve_image, raw)
            image_size = before - image_budget
            limit = min(5000, text_limit - total) + image_size if coursework else text_limit - total
            line = raw[:limit]
            if coursework and len(raw) > limit:
                line = line[:-1] + '…'
            if line:
                texts.append(line)
                total += max(1, len(line) - image_size)
            return line

        def visit(parent):
            for node in parent:
                if total >= text_limit:
                    return
                if node.tag == word + 'p':
                    line = paragraph_text(node)
                    if not line:
                        continue
                    style = node.find(f'{word}pPr/{word}pStyle')
                    is_heading = len(line) <= 60 and (heading_re.match(line) or
                        (style is not None and style.get(word + 'val', '').startswith('Heading')))
                    blocks.append({'heading': line} if is_heading else {'text': line})
                elif node.tag == word + 'tbl':
                    rows = []
                    for row in node.findall(word + 'tr'):
                        cells = ['\n'.join(filter(None, map(paragraph_text, cell.iter(word + 'p'))))
                                 for cell in row.findall(word + 'tc')]
                        if any(cells):
                            rows.append(cells)
                        if total >= text_limit:
                            break
                    if rows:
                        blocks.append({'rows': rows})
                else:
                    visit(node)

        if coursework:
            for para in root.iter(word + 'p'):
                if total >= text_limit:
                    break
                paragraph_text(para)
            return {'texts': texts}
        visit(root)
        return {'texts': texts, 'blocks': blocks}


def main():
    kind = sys.argv[1] if len(sys.argv) > 1 else 'pptx'
    try:
        blob = sys.stdin.buffer.read(MAX_FILE + 1)
        if len(blob) > MAX_FILE:
            raise ValueError('file too large')
        if not zipfile.is_zipfile(io.BytesIO(blob)):
            raise ValueError('not an ooxml zip')
        if kind == 'docx-coursework':
            result = extract_docx(blob, coursework=True)
        else:
            result = {'docx': extract_docx, 'pptx': extract_pptx, 'xlsx': extract_xlsx}[kind](blob)
    except Exception as exc:  # noqa: BLE001 - graceful fallback, message is generic
        result = ({'texts': [], 'blocks': []} if kind == 'docx' else {'slides': []})
        result['error'] = 'preview failed'
    # 显式以 UTF-8 字节写出，避免 Windows 控制台默认 GBK 编码导致上层按 UTF-8 解码乱码
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode('utf-8'))


if __name__ == '__main__':
    main()
