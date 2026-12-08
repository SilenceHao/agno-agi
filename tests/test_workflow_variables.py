from copy import deepcopy
import json
import unittest

from fastapi import HTTPException
from fastapi.testclient import TestClient

from tests.workflow_fixture import WorkflowFixture
from workflow_variables import debug_input_preview, matches_type, normalize_variable_config, read_pointer, render_template, resolve_node_config


class VariableValueTest(unittest.TestCase):
    def test_numbers_exclude_booleans_and_nonfinite_floats(self):
        self.assertTrue(matches_type(10 ** 400, 'number'))
        for value in [True, float('inf'), float('nan'), '3']:
            self.assertFalse(matches_type(value, 'number'))

    def test_debug_truncation_is_explicit_and_preserves_original(self):
        original = {'value': 'abcdefgh'}
        preview = debug_input_preview(original, 5)
        self.assertEqual(preview[:5], json.dumps(original)[:5])
        self.assertGreater(len(preview), 5)
        self.assertIn('实际执行参数保持完整', preview)
        self.assertEqual(original, {'value': 'abcdefgh'})


class WorkflowVariablesTest(unittest.TestCase):
    def setUp(self):
        self.fixture = WorkflowFixture()
        self.client = TestClient(self.fixture.app)

    def tearDown(self):
        self.client.close()
        self.fixture.close()

    def graph(self):
        source = self.fixture.node('Source')
        source['config']['output_fields'] = [{"path": f"/body/{name}", "type": kind, "label": name} for name, kind in [('amount', 'number'), ('count', 'integer'), ('paid', 'boolean'), ('order/id', 'string')]]
        target = self.fixture.node('Target', config={"tool_id": self.fixture.ids['tool2'], "parameters": {"amount": 0, "count": 0, "paid": False, "orderId": ""}, "bindings": {
            f"/parameters/{parameter}": {"node_id": source['id'], "path": path, "type": kind}
            for parameter, path, kind in [('amount', '/body/amount', 'number'), ('count', '/body/count', 'integer'), ('paid', '/body/paid', 'boolean'), ('orderId', '/body/order/id', 'string')]
        }})
        return source, target

    def test_real_http_chain_preserves_types_and_debug_resolved_inputs(self):
        source, target = self.graph()
        agent = self.fixture.node('Summarize', 'agent', {"prompt": f"Amount: {{{{node:{target['id']}:/body}}}}", "deep_thinking": False})
        saved = self.fixture.save([source, target, agent])
        result = self.fixture.run(saved)
        self.assertEqual(self.fixture.calls[1], {"amount": 125.5, "count": 5, "paid": True, "orderId": "O-100"})
        self.assertEqual(json.loads(result['steps'][1]['resolved_input'])['parameters'], self.fixture.calls[1])
        self.assertIn('125.5', self.fixture.prompts[0])
        self.assertEqual(saved['nodes'][1]['config']['bindings'], target['config']['bindings'])

    def test_parameter_type_validation_is_enforced_at_save(self):
        source, target = self.graph()
        source['config']['output_fields'][0]['type'] = 'string'
        target['config']['bindings']['/parameters/amount']['type'] = 'string'
        response = self.client.post('/api/admin/workflows', json=self.fixture.payload([source, target]))
        self.assertEqual(response.status_code, 400)
        self.assertIn('number', response.json()['detail'])
        self.assertEqual(self.fixture.calls, [])

    def test_nonancestor_self_deleted_and_undeclared_references_rejected(self):
        for mode in ['disconnected', 'self', 'deleted', 'undeclared']:
            with self.subTest(mode=mode):
                source, target = self.graph()
                ref = target['config']['bindings']['/parameters/amount']
                if mode == 'self': ref['node_id'] = target['id']
                if mode == 'deleted': ref['node_id'] = self.fixture.key('deleted')
                if mode == 'undeclared': ref['path'] = '/body/notDeclared'
                response = self.client.post('/api/admin/workflows', json=self.fixture.payload([source, target], [] if mode == 'disconnected' else None))
                self.assertEqual(response.status_code, 400)

    def test_missing_or_wrong_actual_type_stops_before_dependent_http(self):
        for mode in ['missing', 'wrong_type', 'null']:
            with self.subTest(mode=mode):
                self.fixture.calls.clear()
                source, target = self.graph()
                source['name'] = mode
                path = '/body/missing' if mode == 'missing' else '/body/paid' if mode == 'wrong_type' else '/body/optional'
                source['config']['output_fields'] = [{"path": path, "type": 'number', "label": mode}]
                target['config']['parameters'] = {"amount": 0}
                target['config']['bindings'] = {'/parameters/amount': {"node_id": source['id'], "path": path, "type": 'number'}}
                payload = self.fixture.payload([source, target]); payload['name'] = mode
                saved = self.fixture.namespace['create_workflow'](payload)
                response = self.client.post(f"/api/admin/workflows/{saved['id']}/run", json={"input": 'question'})
                self.assertEqual(response.status_code, 400, response.text)
                self.assertIn('Target', response.json()['detail'])
                self.assertEqual(len(self.fixture.calls), 1)

    def test_skipped_branch_reference_is_not_silently_empty(self):
        condition = self.fixture.node('Route', 'condition', {"operator": 'equals', "value": 'yes'})
        left = self.fixture.node('Skipped', 'agent', {"prompt": 'left', "deep_thinking": False})
        right = self.fixture.node('Active', 'agent', {"prompt": 'right', "deep_thinking": False})
        join = self.fixture.node('Join', 'agent', {"prompt": f"{{{{node:{left['id']}:/output}}}}", "deep_thinking": False})
        edges = [{"source": condition['id'], "target": left['id'], "source_handle": 'true'}, {"source": condition['id'], "target": right['id'], "source_handle": 'false'}, {"source": left['id'], "target": join['id']}, {"source": right['id'], "target": join['id']}]
        saved = self.fixture.save([condition, left, right, join], edges)
        with self.assertRaises(HTTPException) as failure:
            self.fixture.run(saved)
        self.assertEqual(failure.exception.status_code, 400)
        self.assertIn('Join', failure.exception.detail)
        self.assertEqual(self.fixture.prompts, ['right'])

    def test_legacy_templates_and_condition_keep_existing_behavior(self):
        first = self.fixture.node('First', 'agent', {"prompt": '{{input}}', "deep_thinking": False})
        second = self.fixture.node('Second', 'agent', {"prompt": '{{input}} / {{previous}}', "deep_thinking": False})
        result = self.fixture.run(self.fixture.save([first, second]))
        self.assertEqual(self.fixture.prompts, ['question', 'question / 【First】\nquestion'])
        self.assertNotIn('bindings', self.fixture.namespace['normalize_workflow_nodes']([first])[0]['config'])
        self.assertEqual(result['steps'][0]['output'], 'question')

    def test_bound_condition_and_knowledge_receive_selected_values(self):
        source = self.fixture.node('Source')
        condition = self.fixture.node('Condition', 'condition', {"operator": 'equals', "value": '200', "bindings": {'/subject': {"node_id": source['id'], "path": '/status_code', "type": 'integer'}}})
        knowledge = self.fixture.node('Knowledge', 'knowledge', {"query": '', "max_results": 5, "folder_ids": [], "bindings": {'/query': {"node_id": 'input', "path": '', "type": 'string'}}})
        edges = [{"source": source['id'], "target": condition['id']}, {"source": condition['id'], "target": knowledge['id'], "source_handle": 'true'}]
        result = self.fixture.run(self.fixture.save([source, condition, knowledge], edges))
        self.assertEqual(result['steps'][2]['status'], 'completed')
        self.assertEqual(json.loads(result['steps'][2]['resolved_input']), {'query': 'question'})

    def test_structured_output_survives_text_truncation_and_is_not_retemplated(self):
        source = self.fixture.node('Source')
        source['config']['output_fields'] = [{"path": '/body/long', "type": 'string', "label": 'long'}, {"path": '/body/literal', "type": 'string', "label": 'literal'}]
        target = self.fixture.node('Target', 'agent', {"prompt": f"{{{{node:{source['id']}:/body/long}}}} {{{{node:{source['id']}:/body/literal}}}}", "deep_thinking": False})
        result = self.fixture.run(self.fixture.save([source, target]))
        self.assertGreater(len(self.fixture.prompts[0]), 25000)
        self.assertTrue(self.fixture.prompts[0].endswith('{{input}}'))
        self.assertLess(len(result['steps'][0]['output']), 25000)

    def test_authorization_is_checked_before_http_execution(self):
        source, target = self.graph()
        saved = self.fixture.save([source, target])
        with self.assertRaises(HTTPException) as failure:
            self.fixture.run(saved, {"id": self.fixture.ids['user1'], "role": 'user'})
        self.assertEqual(failure.exception.status_code, 403)
        self.assertEqual(self.fixture.calls, [])
        with self.fixture.connect() as connection:
            connection.execute('UPDATE workflows SET status=? WHERE id=?', ('published', saved['id']))
        published = self.fixture.run(saved, preview=False)
        self.assertNotIn('resolved_input', published['steps'][0])

    def test_json_pointer_escaping_and_safe_nested_binding(self):
        self.assertEqual(read_pointer({'a/b': {'~x': [False]}}, '/a~1b/~0x/0'), False)
        for path in ['/missing', '/a~2b', '/__class__']:
            with self.assertRaises(ValueError): read_pointer({}, path)
        raw = {'parameters': {'nested': [0]}, 'bindings': {'/parameters/nested/0': {'node_id': 'input', 'path': '', 'type': 'string'}}}
        clean = {'parameters': deepcopy(raw['parameters'])}
        normalize_variable_config('http', raw, clean)
        resolved = resolve_node_config({'type': 'http', 'config': clean}, 'hello', '', {}, {})
        self.assertEqual(resolved['parameters'], {'nested': ['hello']})
        self.assertEqual(clean['parameters'], {'nested': [0]})

    def test_malformed_extensions_fail_validation_not_server_error(self):
        source, target = self.graph()
        for bad in [None, [], {"/parameters/amount": {"node_id": source['id'], "path": '/body/amount', "type": {}}}]:
            candidate = deepcopy(target)
            candidate['config']['bindings'] = bad
            response = self.client.post('/api/admin/workflows', json=self.fixture.payload([source, candidate]))
            self.assertEqual(response.status_code, 400, response.text)
        candidate = deepcopy(source)
        candidate['config']['output_fields'][0]['type'] = []
        response = self.client.post('/api/admin/workflows', json=self.fixture.payload([candidate]))
        self.assertEqual(response.status_code, 400)
        nested = {}
        for _ in range(35): nested = {'child': nested}
        candidate['config'] = {'tool_id': self.fixture.ids['tool0'], 'parameters': nested}
        response = self.client.post('/api/admin/workflows', json=self.fixture.payload([candidate]))
        self.assertEqual(response.status_code, 400)

    def test_body_root_can_be_declared_without_losing_builtin_outputs(self):
        source = self.fixture.node('Source')
        source['config']['output_fields'] = [{'path': '/body', 'type': 'object', 'label': 'Response'}]
        target = self.fixture.node('Target', 'agent', {'prompt': '', 'deep_thinking': False, 'bindings': {'/prompt': {'node_id': source['id'], 'path': '/body', 'type': 'object'}}})
        self.fixture.run(self.fixture.save([source, target]))
        self.assertEqual(json.loads(self.fixture.prompts[0])['amount'], 125.5)

    def test_edited_source_schema_invalidates_stored_binding_on_publish(self):
        source, target = self.graph()
        saved = self.fixture.save([source, target])
        # Simulate an old client modifying the tool parameter contract after workflow save.
        with self.fixture.connect() as connection:
            connection.execute('UPDATE http_tools SET parameters_json=? WHERE id=?', (json.dumps([{'name': 'amount', 'type': 'string'}]), self.fixture.ids['tool2']))
        response = self.client.post(f"/api/admin/workflows/{saved['id']}/publish", params={'agent_id': self.fixture.ids['agent']})
        self.assertEqual(response.status_code, 409)


if __name__ == '__main__':
    unittest.main()
