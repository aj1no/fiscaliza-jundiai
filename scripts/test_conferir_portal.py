import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import conferir_portal as portal


class TestConferencia(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.file = self.folder / 'conferencia.js'
        self.source = (portal.root/'frontend/conferencia.js').read_text(encoding='utf8')
        self.file.write_text(self.source, encoding='utf8')
        self.before = json.JSONDecoder().raw_decode(self.source.split(' = ', 1)[1])[0]

    def check_failure(self, fault, status):
        with patch.object(portal, 'query', side_effect=fault):
            with self.assertRaises((ValueError, OSError)):
                portal.run(self.folder, self.folder)
        result = json.loads((self.folder/'resultado.json').read_text(encoding='utf8'))
        self.assertEqual(self.before, result['reference'])
        self.assertEqual(status, result['run']['status'])

    def test_offline(self):
        self.check_failure(OSError('sem conexão'), 'offline')

    def test_missing_row(self):
        def fault(cache, org, year, mode):
            result = self.before[org+str(year)][mode]
            if org=='PMJ' and mode=='paid':
                return dict(result, rows=result['rows'][:-1])
            return result
        self.check_failure(fault, 'blocked')

    def test_one_cent(self):
        def fault(cache, org, year, mode):
            result = self.before[org+str(year)][mode]
            if org=='camara' and mode=='actions':
                first, *rest = result['rows']
                return dict(result, rows=[dict(first,paid=first['paid']+1),*rest],value=result['value']+1)
            return result
        self.check_failure(fault, 'blocked')


if __name__=='__main__':
    unittest.main()
