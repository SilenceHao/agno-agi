import unittest
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from rbac_admin import user_resource_scope
from tests.rbac_fixture import Fixture


class RbacAdminTests(unittest.TestCase):
    def setUp(self):
        self.fixture = Fixture()
        self.client = TestClient(self.fixture.app)
        self.ids = self.fixture.ids

    def tearDown(self):
        self.client.close()
        self.fixture.close()

    def request(self, method, path, agent="agent", **kwargs):
        return self.client.request(method, "/api/admin/iam" + path, params={"agent_id": self.ids[agent], **kwargs.pop("params", {})}, **kwargs)

    def role(self, name="tech"):
        response = self.request("GET", f"/roles/{self.ids[name]}")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def grants(self, current, folders, tools):
        return self.request("PUT", f"/roles/{current['id']}/grants", json={"revision": current["grants_revision"], "knowledge_folder_ids": [self.ids[key] for key in folders], "http_tool_ids": [self.ids[key] for key in tools]})

    def test_authentication_and_admin_gate(self):
        for identity, status in [("anonymous", 401), ("user", 403), ("super_admin", 200)]:
            self.assertEqual(self.request("GET", "/roles", headers={"x-test-identity": identity}).status_code, status)
        self.assertEqual(self.request("PUT", f"/roles/{self.ids['tech']}/grants", headers={"x-test-identity": "user"}, json={"revision": "x", "knowledge_folder_ids": [], "http_tool_ids": []}).status_code, 403)

    def test_pagination_search_and_draft_selection_are_scoped(self):
        first = self.request("GET", "/roles").json()
        self.assertEqual((first["total"], len(first["items"]), first["pages"]), (26, 20, 2))
        self.assertEqual(self.request("GET", "/roles", params={"page": 999}).json()["page"], 2)
        self.assertEqual(self.request("GET", "/roles", params={"q": "%"}).json()["total"], 0)
        resources = self.request("POST", "/resource-page", json={"kind": "knowledge_folder", "selected_ids": [self.ids['folder0'], self.ids['folder26']]}).json()
        self.assertEqual([item["id"] for item in resources["items"]], [self.ids['folder0']])
        self.assertEqual(len(self.request("GET", "/resources", params={"kind": "http_tool", "ids_only": True}).json()["ids"]), 26)
        self.assertEqual(self.request("GET", "/users", params={"q": "user26"}).json()["total"], 1)

    def test_union_preview_sources_empty_scope_and_superadmin(self):
        result = self.request("GET", "/preview", params={"user_id": self.ids['user0'], "kind": "knowledge_folder"}).json()
        self.assertEqual(result["total"], 2)
        self.assertEqual(len(next(item for item in result["items"] if item["id"] == self.ids['folder0'])["sources"]), 2)
        with self.fixture.connect() as connection:
            scope = user_resource_scope(connection, self.ids['user0'])
        self.assertEqual({item["id"] for item in result["items"]}, scope['knowledge_folder'])
        self.assertEqual(self.request("GET", "/preview", params={"user_id": self.ids['user1'], "kind": "knowledge_folder"}).json()["total"], 0)
        tools = self.request("GET", "/preview", params={"user_id": self.ids['user0'], "kind": "http_tool"}).json()["items"]
        self.assertEqual({item['id'] for item in tools if item['available']}, {self.ids['tool0']})
        admin = self.request("GET", "/preview", params={"user_id": self.ids['admin'], "kind": "http_tool", "page_size": 100}).json()
        self.assertTrue(admin['is_super_admin'])
        self.assertEqual((admin['total'], sum(item['available'] for item in admin['items'])), (26, 25))

    def test_cross_workspace_rejected_atomically(self):
        current = self.role()
        self.assertEqual(self.grants(current, ['folder1', 'folder26'], ['tool0']).status_code, 404)
        self.assertEqual(self.role()['knowledge_folder_ids'], current['knowledge_folder_ids'])
        self.assertEqual(self.request("GET", f"/roles/{self.ids['tech']}", agent="other_agent").status_code, 404)
        self.assertEqual(self.request("GET", "/preview", params={"user_id": self.ids['outsider'], "kind": "knowledge_folder"}).status_code, 404)
        response = self.request("POST", f"/roles/{self.ids['tech']}/members", json={"revision": current['members_revision'], "action": "add", "user_ids": [self.ids['user1'], self.ids['outsider']]})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.role()['user_count'], 1)

    def test_concurrent_grant_edit_detected_without_partial_write(self):
        current = self.role()
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(lambda folder: self.grants(current, [folder], ['tool0']), ['folder2', 'folder3']))
        self.assertEqual(sorted(item.status_code for item in results), [200, 409])
        final = self.role()
        self.assertIn(final['knowledge_folder_ids'], [[self.ids['folder2']], [self.ids['folder3']]])
        self.assertEqual(final['http_tool_ids'], [self.ids['tool0']])

    def test_system_role_constraints_and_name_uniqueness(self):
        default = self.role('default')
        self.assertEqual(self.request("PUT", f"/roles/{default['id']}", json={"name": "Other", "revision": default['basic_revision']}).status_code, 409)
        self.assertEqual(self.request("DELETE", f"/roles/{default['id']}", params={"expected": "x"}).status_code, 409)
        self.assertEqual(self.grants(default, ['folder3'], []).status_code, 200)
        created = self.request("POST", "/roles", json={"name": "Fresh"})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(self.request("POST", "/roles", json={"name": "fresh"}).status_code, 409)
        self.assertEqual(self.request("POST", "/roles", json={"name": "  "}).status_code, 400)

    def test_member_changes_preserve_other_roles_and_assignment_time(self):
        original = self.request("GET", f"/users/{self.ids['user0']}/roles").json()
        role = self.role()
        response = self.request("POST", f"/roles/{role['id']}/members", json={"revision": role['members_revision'], "action": "add", "user_ids": [self.ids['user0'], self.ids['user1']]})
        self.assertEqual(response.json()['affected'], 1)
        again = self.request("GET", f"/users/{self.ids['user0']}/roles").json()
        self.assertEqual(again, original)
        response = self.request("POST", f"/roles/{role['id']}/members", json={"revision": response.json()['role']['members_revision'], "action": "remove", "user_ids": [self.ids['user0']]})
        self.assertEqual(response.status_code, 200)
        current = self.request("GET", f"/users/{self.ids['user0']}/roles").json()
        self.assertEqual([item['id'] for item in current['roles']], [self.ids['finance']])
        self.assertEqual(current['roles'][0]['assigned_at'], next(item['assigned_at'] for item in original['roles'] if item['id'] == self.ids['finance']))
        self.assertEqual(self.request("POST", f"/roles/{role['id']}/members", json={"revision": role['members_revision'], "action": "add", "user_ids": [self.ids['user2']]}).status_code, 409)

    def test_user_assignment_revision_and_cross_agent_atomicity(self):
        path = f"/users/{self.ids['user0']}/roles"
        current = self.request("GET", path).json()
        self.assertEqual(self.request("PUT", path, json={"revision": current['revision'], "role_ids": [self.ids['tech'], self.ids['other_role']]}).status_code, 404)
        self.assertEqual(self.request("GET", path).json(), current)
        self.assertEqual(self.request("PUT", path, json={"revision": current['revision'], "role_ids": []}).status_code, 200)
        self.assertEqual(self.request("PUT", path, json={"revision": current['revision'], "role_ids": [self.ids['tech']]}).status_code, 409)
        self.assertEqual(self.request("PUT", f"/users/{self.ids['admin']}/roles", json={"revision": "x", "role_ids": []}).status_code, 409)

    def test_user_summary_bounds_role_names_but_reports_full_count(self):
        path = f"/users/{self.ids['user0']}/roles"
        current = self.request("GET", path).json()
        chosen = [self.ids[f'role{index}'] for index in range(10)]
        self.assertEqual(self.request("PUT", path, json={"revision": current['revision'], "role_ids": chosen}).status_code, 200)
        summary = self.request("GET", "/users", params={"q": "user0"}).json()['items'][0]
        self.assertEqual((summary['role_count'], len(summary['roles'])), (10, 3))
        self.assertEqual(len(self.request("GET", path).json()['roles']), 10)

    def test_delete_revision_guards_members_and_cascades_only_target(self):
        path = f"/roles/{self.ids['tech']}"
        deletion = self.request("GET", path + "/deletion").json()
        self.grants(self.role(), ['folder2'], [])
        self.assertEqual(self.request("DELETE", path, params={"expected": deletion['revision']}).status_code, 409)
        deletion = self.request("GET", path + "/deletion").json()
        self.assertEqual(self.request("DELETE", path, params={"expected": deletion['revision']}).status_code, 200)
        roles = self.request("GET", f"/users/{self.ids['user0']}/roles").json()
        self.assertEqual([item['id'] for item in roles['roles']], [self.ids['finance']])


if __name__ == '__main__':
    unittest.main()
