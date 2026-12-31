"""The TEST SQL switch never accepts a production or ambiguous binding."""
import importlib.util
import io
from pathlib import Path
import unittest
import zipfile

SPEC = importlib.util.spec_from_file_location('recipe_switch', Path(__file__).resolve().parents[1] / 'tools' / 'nap-test-recipe-switch.py')
SWITCH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SWITCH)


class RecipeSwitchTests(unittest.TestCase):
    def row(self, bindings):
        return {'serviceConfig': {'secretEnvironmentVariables': bindings}}

    def test_only_recipe_alias_changes(self):
        nap = {'key': SWITCH.OLD, 'secret': SWITCH.OLD, 'projectId': 'livepalmes-test', 'version': '2'}
        smtp = {'key': 'MAIL', 'secret': 'MAIL', 'projectId': 'livepalmes-test', 'version': '6'}
        result, active, ready = SWITCH.binding(self.row([nap, smtp]), '3')
        self.assertTrue(active)
        self.assertFalse(ready)
        self.assertEqual(result, [{**nap, 'secret': SWITCH.NEW, 'version': '3'}, smtp])
        self.assertEqual(nap['secret'], SWITCH.OLD)
        self.assertTrue(SWITCH.binding(self.row(result), '3')[2])

    def test_production_secret_and_duplicates_refused(self):
        nap = {'key': SWITCH.OLD, 'secret': SWITCH.OLD, 'projectId': 'livepalmes', 'version': '1'}
        with self.assertRaises(ValueError):
            SWITCH.binding(self.row([nap]), '3')
        good = {**nap, 'projectId': 'livepalmes-test'}
        with self.assertRaises(ValueError):
            SWITCH.binding(self.row([good, good]), '3')
        with self.assertRaises(ValueError):
            SWITCH.binding(self.row([{**good, 'secret': 'UNKNOWN'}]), '3')

    def test_archive_path_traversal_refused(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('../outside.js', 'test')
        with self.assertRaises(ValueError):
            SWITCH.archive_files(buffer.getvalue())

    def test_production_api_refused_before_network(self):
        with self.assertRaises(ValueError):
            SWITCH.Api().call('projects/livepalmes/locations/europe-west1/functions/readNapPublicSwimmer')


if __name__ == '__main__':
    unittest.main()
