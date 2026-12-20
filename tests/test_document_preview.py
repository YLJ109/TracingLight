import io
import unittest
import zipfile

from services.documents.document_preview import extract_docx


def docx_with_body(body):
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as doc:
        doc.writestr('word/document.xml', (
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f'<w:body>{body}</w:body></w:document>'
        ))
    return output.getvalue()


class DocumentPreviewTest(unittest.TestCase):
    def test_coursework_preserves_breaks_and_later_questions_after_inline_images(self):
        image = 'iVBORw0KGgo' + 'A' * 195000
        document = docx_with_body(f'''
            <w:p><w:r><w:t>学生答案：甲</w:t><w:br/><w:t>乙</w:t></w:r></w:p>
            <w:p><w:r><w:t>正确答案：{image}</w:t></w:r></w:p>
            <w:p><w:r><w:t>题目得分：3</w:t></w:r></w:p>
        ''')
        self.assertEqual(extract_docx(document, coursework=True)['texts'],
                         ['学生答案：甲\n乙', '正确答案：' + image, '题目得分：3'])

    def test_cover_keeps_cells_in_their_original_rows(self):
        document = docx_with_body('''
            <w:p><w:r><w:t>实验报告</w:t></w:r></w:p>
            <w:tbl>
              <w:tr>
                <w:tc><w:p><w:r><w:t>课 程：</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>深度学习</w:t></w:r></w:p></w:tc>
              </w:tr>
              <w:tr>
                <w:tc><w:p><w:r><w:t>班级：</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>智能科学与技术</w:t></w:r></w:p>
                      <w:p><w:r><w:t>2班</w:t></w:r></w:p></w:tc>
              </w:tr>
            </w:tbl>
            <w:p><w:r><w:t>一、实验目的</w:t></w:r></w:p>
            <w:p><w:r><w:t>记录实验过程。</w:t></w:r></w:p>
        ''')
        self.assertEqual(extract_docx(document)['blocks'], [
            {'text': '实验报告'},
            {'rows': [['课 程：', '深度学习'], ['班级：', '智能科学与技术\n2班']]},
            {'heading': '一、实验目的'},
            {'text': '记录实验过程。'},
        ])

    def test_table_only_document_is_readable(self):
        document = docx_with_body('''
            <w:tbl><w:tr>
              <w:tc><w:p/></w:tc>
              <w:tc><w:p><w:r><w:t>42</w:t></w:r></w:p></w:tc>
            </w:tr></w:tbl>
        ''')
        self.assertEqual(extract_docx(document)['blocks'], [{'rows': [['', '42']]}])
