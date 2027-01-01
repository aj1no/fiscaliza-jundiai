from datetime import datetime
from unittest import TestCase
from atualizar_site import need_full, fingerprint


class Rotina(TestCase):
    def test_virada_de_ano(self):
        stamp='2026-12-31T23:59:59-03:00'
        now=datetime.fromisoformat('2027-01-01T00:00:01-03:00')
        self.assertTrue(need_full(now,stamp,stamp,{}))
        today=now.isoformat()
        self.assertFalse(need_full(now,today,today,{}))
        self.assertTrue(need_full(now,today,today,{'records':today}))
        self.assertTrue(need_full(now,today,stamp,{}))

    def test_consultas_em_utc_usam_o_fuso_da_rotina(self):
        now=datetime.fromisoformat('2027-01-01T00:00:01-03:00')
        previous='2027-01-01T02:59:59+00:00'
        current='2027-01-01T03:00:00+00:00'
        self.assertTrue(need_full(now,previous,current,{}))
        self.assertFalse(need_full(now,current,current,{}))

    def test_edicao_atrasada(self):
        rows=[{'titulo':'A'},{'titulo':'B'}]
        self.assertNotEqual(fingerprint(rows),fingerprint([rows[0],{'titulo':'C'}]))
