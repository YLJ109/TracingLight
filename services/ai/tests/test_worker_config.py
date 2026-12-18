import os
import unittest
from unittest.mock import patch
from tracinglight_ai.workflow import prepare


class WorkerConfigTests(unittest.TestCase):
    @patch.dict(os.environ, {'AI_PROVIDER': 'legacy', 'ZHIPU_API_KEY': 'synthetic'})
    def test_mismatch_is_rejected_before_any_call(self):
        with self.assertRaises(ValueError):
            prepare({'payload': {'provider': 'deepseek', 'model': 'deepseek-flash'}})

    @patch.dict(os.environ, {'AI_PROVIDER': 'legacy', 'ZHIPU_API_KEY': 'synthetic'})
    def test_selected_model_without_internals(self):
        body = prepare({'payload': {'provider': 'legacy', 'model': 'custom-model'}})['payload']
        self.assertEqual(body, {'model': 'custom-model'})

    @patch.dict(os.environ, {'AI_PROVIDER': 'deepseek', 'DEEPSEEK_API_KEY': 'synthetic'})
    def test_deepseek_pinned_for_queue(self):
        body = prepare({'payload': {'provider': 'deepseek', 'model': 'other'}})['payload']
        self.assertEqual(body, {'model': 'deepseek-flash', 'thinking': {'type': 'disabled'}})
