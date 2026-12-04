import tempfile,json,unittest
from pathlib import Path
import release_recovery as R
class Recovery(unittest.TestCase):
    def test_exact_snapshot(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t);rev="a"*40;version="b"*40
            names=["index.html","global-economic-assistant.js","style.css","scenario.html","analyst-cockpit.html"]
            for n in names:(p/n).write_text(n)
            (p/"version.txt").write_text(version);(p/"source-version.txt").write_text(rev)
            (p/"test.json").write_text("{}")
            files={"test.json":R.provenance.file_info(p/"test.json")}
            m=dict(schema="1",source_revision=rev,files=files,data_fingerprint=R.provenance.fingerprint(files))
            raw=json.dumps(m).encode();(p/"data-manifest.json").write_bytes(raw)
            r=dict(schema=1,status="public_verified",version=version,source_revision=rev,manifest_sha256=R.provenance.sha(raw),data_fingerprint=m["data_fingerprint"],run_id=1,run_attempt=1,verified_at="2026-12-04T00:00:00+00:00",analytics_sha256={n:R.sha_file(p/n) for n in names})
            self.assertEqual(R.verify(p,r)["deployment"],"not_performed")
            (p/"style.css").write_text("changed")
            with self.assertRaises(ValueError):R.verify(p,r)
            (p/"style.css").write_text("style.css")
            (p/"test.json").write_text("[]")
            with self.assertRaises(ValueError):R.verify(p,r)
            (p/"test.json").write_text("{}")
            with self.assertRaises(ValueError):R.verify(p,dict(r,status="failed"))
            with self.assertRaises(ValueError):R.verify(p,dict(r,version="c"*40))
            with self.assertRaises(ValueError):R.verify(p,dict(r,analytics_sha256={**r["analytics_sha256"],"../bad.js":"a"*64}))
if __name__=="__main__":unittest.main()
