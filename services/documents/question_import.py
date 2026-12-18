"""Read one bounded OOXML question table from stdin. No extraction, URLs or formulas."""
import io
import json
import re
import sys
import zipfile
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

HEADINGS = ['题型', '难度', '题干', '选项', '答案', '分值', '解析', '知识点']
EXAMPLE = ['单选题', '简单', '下列哪个整数是偶数？', '1|2|3|5', 'B', '5', '2 能被 2 整除。', '']
MAX_FILE = 2 * 1024 * 1024
MAX_EXPANDED = 8 * 1024 * 1024
OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'


class Invalid(ValueError):
    pass


def template(kind):
    out = io.BytesIO()
    root = 'xl/workbook.xml' if kind == 'xlsx' else 'word/document.xml'
    mime = 'spreadsheetml.sheet' if kind == 'xlsx' else 'wordprocessingml.document'
    types = ('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
             '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
             '<Default Extension="xml" ContentType="application/xml"/>'
             f'<Override PartName="/{root}" ContentType="application/vnd.openxmlformats-officedocument.{mime}.main+xml"/>')
    rel = ('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
           '<Relationship Id="rId1" Type="' + OFFICE + '/{0}" Target="{1}"/></Relationships>')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('_rels/.rels', rel.format('officeDocument', root))
        if kind == 'xlsx':
            types += '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            archive.writestr(root, f'<workbook xmlns="{SHEET}" xmlns:r="{OFFICE}"><sheets><sheet name="题库" sheetId="1" r:id="rId1"/></sheets></workbook>')
            archive.writestr('xl/_rels/workbook.xml.rels', rel.format('worksheet', 'worksheets/sheet1.xml'))
            sheet = f'<worksheet xmlns="{SHEET}"><cols><col min="1" max="8" width="22" customWidth="1"/></cols><sheetData>'
            for i, row in enumerate([HEADINGS, EXAMPLE], 1):
                cells = ''.join(f'<c r="{chr(65+j)}{i}" t="inlineStr"><is><t>{escape(v)}</t></is></c>' for j, v in enumerate(row))
                sheet += f'<row r="{i}">{cells}</row>'
            archive.writestr('xl/worksheets/sheet1.xml', sheet + '</sheetData></worksheet>')
        else:
            borders = ''.join(f'<w:{key} w:val="single" w:sz="4"/>' for key in ['top','bottom','left','right','insideH','insideV'])
            doc = f'<w:document xmlns:w="{WORD}"><w:body><w:tbl><w:tblPr><w:tblBorders>{borders}</w:tblBorders></w:tblPr>'
            doc += '<w:tblGrid>' + ''.join(f'<w:gridCol w:w="{w}"/>' for w in (1100,900,2700,1800,900,900,2200,1250)) + '</w:tblGrid>'
            for row in [HEADINGS, EXAMPLE]:
                doc += '<w:tr>' + ''.join(f'<w:tc><w:p><w:r><w:t>{escape(v)}</w:t></w:r></w:p></w:tc>' for v in row) + '</w:tr>'
            archive.writestr(root, doc + '</w:tbl><w:p/><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr></w:body></w:document>')
        archive.writestr('[Content_Types].xml', types + '</Types>')
    return out.getvalue()


def xml(archive, name):
    data = archive.read(name).decode('utf-8-sig')
    if '\x00' in data or '<!' in data or data.count('<') > 150000:
        raise Invalid('文件包含不支持的 XML 声明或结构过于复杂')
    return ET.fromstring(data)


def text(node):
    return ''.join(t.text or '' for t in node.findall('.//{*}t'))


def excel(archive):
    sheets = [p for p in archive.namelist() if re.fullmatch(r'xl/worksheets/[^/]+\.xml', p)]
    if len(sheets) != 1:
        raise Invalid('Excel 请只保留一张工作表')
    strings = 'xl/sharedStrings.xml'
    shared = [text(si) for si in xml(archive, strings).findall('{*}si')] if strings in archive.namelist() else []
    sheet = xml(archive, sheets[0])
    if sheet.find('.//{*}mergeCell') is not None:
        raise Invalid('请取消合并单元格')
    last = 0
    for row in sheet.findall('{*}sheetData/{*}row'):
        line = int(row.get('r', last + 1))
        if not last < line <= 1048576:
            raise Invalid('工作表行号无效')
        last = line
        cells = [''] * len(HEADINGS)
        index = 0
        for cell in row.findall('{*}c'):
            if cell.find('{*}f') is not None:
                raise Invalid(f'第 {line} 行含公式，请粘贴为纯文本')
            ref = cell.get('r')
            if ref:
                match = re.fullmatch(r'([A-H])' + str(line), ref)
                if not match or ord(match[1])-65 < index:
                    raise Invalid(f'第 {line} 行列数或顺序不符')
                index = ord(match[1])-65
            if index >= len(cells):
                raise Invalid(f'第 {line} 行超出模板列数')
            kind = cell.get('t', 'n')
            value = cell.findtext('{*}v') or ''
            if kind == 's' and value.isdecimal() and int(value) < len(shared):
                value = shared[int(value)]
            elif kind == 'inlineStr':
                value = text(cell)
            elif kind not in ('str', 'n'):
                raise Invalid(f'第 {line} 行请使用文本或数字单元格')
            cells[index] = value
            index += 1
        yield line, cells


def word(archive):
    doc = xml(archive, 'word/document.xml')
    tables = doc.findall('.//{*}tbl')
    if len(tables) != 1:
        raise Invalid('Word 请提供一张题目表格')
    for line, row in enumerate(tables[0].findall('{*}tr'), 1):
        cells = row.findall('{*}tc')
        if len(cells) != len(HEADINGS) or row.find('.//{*}vMerge') is not None:
            raise Invalid(f'第 {line} 行须为八列，不可合并单元格')
        yield line, ['\n'.join(text(p) for p in c.findall('{*}p')) for c in cells]


def parse(blob, kind):
    if len(blob) > MAX_FILE:
        raise Invalid('文件不能超过 2 MiB')
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        names = archive.namelist()
        if len(names)>256 or len(set(names))!=len(names) or sum(i.file_size for i in archive.infolist())>MAX_EXPANDED:
            raise Invalid('文档过大或包含重复文件，请精简后重试')
        for info in archive.infolist():
            name = info.filename.lower()
            if info.flag_bits & 1 or info.compress_type not in (0,8) or name.endswith('.bin') or '/externallinks/' in name:
                raise Invalid('不支持加密、宏或外部链接')
            if name.endswith('.rels'):
                for rel in xml(archive, info.filename):
                    if rel.get('TargetMode','Internal') != 'Internal' or re.match(r'^(?:[a-zA-Z]+:|//)', rel.get('Target','')):
                        raise Invalid('请移除文档中的外部链接')
        rows = []
        size = 0
        first = True
        for line, cells in (excel(archive) if kind == 'xlsx' else word(archive)):
            if first and line != 1:
                raise Invalid('第一行必须包含完整表头')
            first = False
            size += sum(len(v) for v in cells)
            if size > 250000:
                raise Invalid('每批最多 25 万个字符')
            cells = [v.strip() for v in cells]
            if line == 1:
                if cells != HEADINGS:
                    raise Invalid('第一行列名与模板不符，请使用下载的模板')
            elif any(cells):
                if len(rows) >= 200:
                    raise Invalid('每批最多 200 题、25 万个字符')
                rows.append({'line':line,'cells':cells})
        if not rows:
            raise Invalid('表格中没有可导入的题目')
        return rows


if __name__ == '__main__':
    action, kind = sys.argv[1:]
    if action == 'template':
        sys.stdout.buffer.write(template(kind))
    else:
        try:
            result = {'rows':parse(sys.stdin.buffer.read(MAX_FILE+1), kind)}
        except Invalid as exc:
            result = {'error':str(exc)}
        except (KeyError, ValueError, ET.ParseError, zipfile.BadZipFile, RuntimeError, OSError):
            result = {'error':'文档损坏或格式不符，请使用模板'}
        sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode('utf-8'))
