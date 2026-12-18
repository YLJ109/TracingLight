import os
import unittest
from unittest.mock import patch

import httpx

from tracinglight_ai.workflow import workflow


@patch.dict(os.environ, {'ZHIPU_API_KEY': 'synthetic', 'AI_PROVIDER': 'legacy'})
@patch('tracinglight_ai.workflow.call_provider')
class WorkflowTests(unittest.TestCase):
    def test_recovers_connection_once(self, call):
        call.side_effect = [httpx.ConnectError('offline'), {'message': {'content': 'ok'}}]
        result = workflow.invoke({'payload': {'messages': []}})
        self.assertEqual(result['content'], 'ok')
        self.assertEqual(call.call_count, 2)

    def test_connection_retry_stops(self, call):
        call.side_effect = httpx.ConnectTimeout('timeout')
        with self.assertRaises(httpx.ConnectTimeout):
            workflow.invoke({'payload': {}})
        self.assertEqual(call.call_count, 2)

    def test_read_timeout_is_not_resubmitted(self, call):
        call.side_effect = httpx.ReadTimeout('timeout')
        with self.assertRaises(httpx.ReadTimeout):
            workflow.invoke({'payload': {}})
        self.assertEqual(call.call_count, 1)

    def test_rejects_incomplete_output(self, call):
        call.return_value = {'message': {'content': 'partial'}, 'finish_reason': 'length'}
        with self.assertRaises(ValueError):
            workflow.invoke({'payload': {}})
        self.assertEqual(call.call_count, 1)


@patch.dict(os.environ, {'AI_PROVIDER': 'deepseek', 'ZHIPU_API_KEY': 'other',
                         'ZHIPU_BASE_URL': 'https://example.invalid', 'DEEPSEEK_API_KEY': 'synthetic'})
class DeepSeekTests(unittest.TestCase):
    @patch('tracinglight_ai.workflow.httpx.Client')
    def test_flash_only(self, factory):
        post = factory.return_value.__enter__.return_value.post
        post.return_value.json.return_value = {'choices': [{'message': {'content': 'ok'}}]}
        result = workflow.invoke({'payload': {'model': 'other', 'thinking': {'type': 'enabled'}, 'max_tokens': 32}})
        self.assertEqual(result['content'], 'ok')
        post.assert_called_once_with('https://api.deepseek.com/chat/completions',
                                     headers={'Authorization': 'Bearer synthetic'},
                                     json={'model': 'deepseek-flash', 'thinking': {'type': 'disabled'}, 'max_tokens': 32})

    @patch.dict(os.environ, {'DEEPSEEK_API_KEY': ''})
    @patch('tracinglight_ai.workflow.call_provider')
    def test_no_fallback(self, call):
        with self.assertRaises(ValueError):
            workflow.invoke({'payload': {}})
        call.assert_not_called()
