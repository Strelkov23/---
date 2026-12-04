import unittest,json
import interface_audit_receipt as R
class AuditReceipt(unittest.TestCase):
    def test_receipt(self):
        rev="a"*40
        files={"test.json":{"sha256":"b"*64,"bytes":3}}
        manifest=dict(schema="1",source_revision=rev,files=files,data_fingerprint=R.provenance.fingerprint(files))
        raw=json.dumps(manifest).encode()
        report=b'[{"page":"index.html"}]'
        r=R.receipt(report,raw,b"audit",rev,"132.0.0.0","2026-12-04T07:00:00+00:00","light_dark")
        self.assertEqual(r["source_revision"],rev)
        self.assertEqual(r["measurements"],1)
        self.assertTrue(R.verify_report(r,report))
        with self.assertRaises(ValueError):R.verify_report(r,report+b" ")
        with self.assertRaises(ValueError):R.receipt(report,raw,b"audit","c"*40,"132.0","2026-12-04T07:00:00+00:00","light")
        with self.assertRaises(ValueError):R.receipt(report,json.dumps(dict(manifest,data_fingerprint="d"*64)).encode(),b"audit",rev,"132.0","2026-12-04T07:00:00+00:00","light")
if __name__=="__main__":unittest.main()
