import os
from typing import NotRequired, TypedDict

import httpx
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    payload: dict
    choice: NotRequired[dict]
    content: NotRequired[str]
    connection_failed: NotRequired[bool]
    attempts: NotRequired[int]


def prepare(state):
    payload = dict(state['payload'])
    expected = payload.pop('provider', None)
    deepseek = os.environ.get('AI_PROVIDER') == 'deepseek'
    if expected is not None and expected != ('deepseek' if deepseek else 'legacy'):
        raise ValueError('Worker provider configuration mismatch')
    key = os.environ.get('DEEPSEEK_API_KEY' if deepseek else 'ZHIPU_API_KEY', '').strip()
    if not key:
        raise ValueError('Provider is not configured')
    model = 'deepseek-flash' if deepseek else os.environ.get('ZHIPU_MODEL', 'glm-4.7-flash')
    if not deepseek and expected == 'legacy' and payload.get('model'):
        model = payload['model']
    body = {**payload, 'model': model}
    if deepseek or model == 'glm-4.7-flash':
        body['thinking'] = {'type': 'disabled'}
    return {'payload': body}


def request_model(state):
    attempts = state.get('attempts', 0) + 1
    try:
        choice = call_provider(state['payload'])
    except (httpx.ConnectError, httpx.ConnectTimeout):
        # Only retry a failed connection. A read timeout may already have incurred costs.
        if attempts >= 2:
            raise
        return {'connection_failed': True, 'attempts': attempts}
    return {'choice': choice, 'connection_failed': False, 'attempts': attempts}


def call_provider(body):
    if os.environ.get('AI_PROVIDER') == 'deepseek':
        key = os.environ['DEEPSEEK_API_KEY'].strip()
        base_url = 'https://api.deepseek.com'
    else:
        key = os.environ['ZHIPU_API_KEY'].strip()
        base_url = os.environ.get('ZHIPU_BASE_URL', 'https://open.bigmodel.cn/api/paas/v4')
    with httpx.Client(timeout=httpx.Timeout(60, connect=8)) as client:
        response = client.post(base_url.rstrip('/') + '/chat/completions',
                               headers={'Authorization': 'Bearer '+key}, json=body)
        response.raise_for_status()
        return response.json()['choices'][0]


def validate(state):
    choice = state['choice']
    if choice.get('finish_reason') in ('length', 'content_filter'):
        raise ValueError('Incomplete output')
    content = choice['message']['content']
    if not isinstance(content, str) or not content.strip():
        raise ValueError('Empty output')
    return {'content': content}


graph = StateGraph(State)
graph.add_node('prepare', prepare)
graph.add_node('request_model', request_model)
graph.add_node('validate', validate)
graph.add_edge(START, 'prepare')
graph.add_edge('prepare', 'request_model')
graph.add_conditional_edges('request_model',
                            lambda state: 'retry' if state['connection_failed'] else 'check',
                            {'retry': 'request_model', 'check': 'validate'})
graph.add_edge('validate', END)
workflow = graph.compile()
