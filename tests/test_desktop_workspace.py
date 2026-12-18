import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'src' / 'app'


class DesktopWorkspace(unittest.TestCase):
    def test_nav_targets_exist_and_are_unique(self):
        for role in ('student', 'teacher', 'admin'):
            layout = (ROOT / role / 'layout.tsx').read_text(encoding='utf8')
            self.assertIn('<RoleWorkspace', layout)
            urls = re.findall(r'''href:\s*['"](/[^'"]+)''', layout)
            self.assertTrue(urls)
            self.assertEqual(len(urls), len(set(urls)))
            for url in urls:
                self.assertEqual(url.split('/')[1], role)
                self.assertTrue((ROOT / url[1:] / 'page.tsx').exists(), url)

    def test_desktop_pages_reuse_tables_and_do_not_cap_workspace(self):
        pages = [path for role in ('student', 'teacher', 'admin')
                 for path in (ROOT / role).rglob('page.tsx')]
        features = list((ROOT.parent / 'features').rglob('*.tsx'))
        for path in pages + features:
            source = path.read_text(encoding='utf8')
            self.assertNotIn('<table', source, str(path))
            self.assertNotRegex(source, r'<(?:PageFrame|main)\b[^>]*max-w-\d+xl', str(path))
            self.assertNotRegex(source, r'<div className="[^"]*(?:mx-auto[^"]*max-w-[4-7]xl|max-w-[4-7]xl[^"]*mx-auto)', str(path))

    def test_directory_uses_the_role_specific_data_source(self):
        for role, component, implementation, endpoint in [
            ('teacher', 'TeacherCourses', 'features/courses/teacher-courses.tsx', '/api/teacher/courses?view=directory'),
            ('admin', 'CourseDirectory', 'components/course-directory.tsx', '/api/admin/overview?view=courses'),
            ('student', 'CourseCatalog', 'app/student/courses/page.tsx', '/api/student/courses?view=catalog'),
        ]:
            with self.subTest(role=role):
                page = (ROOT / role / 'courses' / 'page.tsx').read_text(encoding='utf8')
                self.assertIn(f'<{component}', page)
                source = (ROOT.parent / implementation).read_text(encoding='utf8')
                self.assertIn(endpoint, source)
                if role != 'admin':
                    self.assertNotIn('/api/admin/', source)
