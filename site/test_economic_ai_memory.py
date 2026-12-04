import unittest
from economic_ai_memory import delta,keys,validate,track_backlog,NOTE,STATES,FILE,MAX_HISTORY
class MemoryTests(unittest.TestCase):
    def test_delta(self):
        self.assertEqual(delta({"a","b"},{"b","c","d"}),{"added":2,"missing":1,"total":3})
    def test_duplicate(self):
        with self.assertRaises(ValueError):keys([{"id":"a"},{"id":"a"}],"id")
    def test_memory(self):
        row={"time":"2026-11-27T03:17:00+00:00","changes":{"series":{"added":1,"missing":0,"total":1}},"freshness":{k:0 for k in STATES},"recent_rejected":0,"recent_import_events":0}
        d={"schema":1,"note":NOTE,"built":row["time"],"latest":row,"history":[row],"files":{},"backlog":[]}
        self.assertEqual(validate(d)["memory_snapshots"],1)
        d["history"].append(row)
        with self.assertRaises(ValueError):validate(d)
    def test_backlog_migration_and_transitions(self):
        a="2026-12-01T00:00:00+00:00"
        b="2026-12-02T00:00:00+00:00"
        c="2026-12-03T00:00:00+00:00"
        old=[{"id":"a","state":"unavailable"},{"id":"b","state":"cached"}]
        new=[{"id":"a","state":"partial"},{"id":"c","state":"waiting"}]
        tracked,summary=track_backlog(new,{"built":a,"backlog":old},b)
        self.assertEqual(summary,dict(baseline_available=True,entered=1,left=1,state_changed=1,persistent=1))
        self.assertEqual(tracked[0],dict(id="a",state="partial",first_observed=a,last_state_change=b,snapshots=2))
        saved={"built":b,"backlog":new,"backlog_tracking":tracked}
        again,summary=track_backlog(new,saved,b)
        self.assertEqual(again,tracked)
        later,summary=track_backlog(new,saved,c)
        self.assertEqual(later[0]["snapshots"],3)
        self.assertEqual(later[0]["last_state_change"],b)
        self.assertEqual(summary["persistent"],2)
        with self.assertRaises(ValueError):track_backlog(new,saved,a)
    def test_initial_tracking(self):
        a="2026-12-01T00:00:00+00:00"
        tracked,summary=track_backlog([{"id":"a","state":"waiting"}],None,a)
        self.assertFalse(summary["baseline_available"])
        self.assertEqual(tracked[0]["snapshots"],1)
        self.assertEqual(summary["persistent"],0)
    def test_tracking_validation(self):
        a="2026-12-01T00:00:00+00:00"
        backlog=[{"id":"a","state":"waiting"}]
        tracked,summary=track_backlog(backlog,None,a)
        freshness={k:0 for k in STATES};freshness["waiting"]=1
        row=dict(time=a,changes={},freshness=freshness,recent_rejected=0,recent_import_events=0,backlog_delta=summary)
        d=dict(schema=1,note=NOTE,built=a,latest=row,history=[row],files={},backlog=backlog,backlog_tracking=tracked)
        validate(d)
        tracked[0]["snapshots"]=0
        with self.assertRaises(ValueError):validate(d)
    def test_source_task_priorities(self):
        from economic_ai_memory import source_tasks
        stamp="2026-12-04T06:00:00+00:00"
        backlog=[dict(id="a",state="unavailable",next_check=None),
                 dict(id="b",state="unavailable",next_check="2026-12-05T00:00:00+00:00"),
                 dict(id="c",state="partial",next_check="2026-12-03T00:00:00+00:00"),
                 dict(id="d",state="waiting",next_check="bad"),
                 dict(id="e",state="overdue",next_check=None)]
        tracking=[dict(id=r["id"],state=r["state"],snapshots=n,first_observed=stamp) for r,n in zip(backlog,[3,4,2,1,1])]
        result=source_tasks(backlog,tracking,stamp)
        self.assertEqual(result["counts"],{"1":2,"2":2,"3":1})
        self.assertEqual([r["id"] for r in result["rows"]],["a","c","e","d","b"])
        self.assertEqual(result["rows"][-1]["schedule"],"scheduled_later")
        self.assertTrue(all(r["execution"]=="review_only" and r["acceptance"] for r in result["rows"]))
        self.assertEqual(source_tasks([],[],stamp)["counts"],{"1":0,"2":0,"3":0})
        with self.assertRaises(ValueError):source_tasks(backlog,tracking[:-1],stamp)
        tracking[0]["state"]="waiting"
        with self.assertRaises(ValueError):source_tasks(backlog,tracking,stamp)
    def test_self_reference(self):
        row={"time":"2026-11-27T03:17:00+00:00","changes":{},"freshness":{k:0 for k in STATES},"recent_rejected":0,"recent_import_events":0}
        d={"schema":1,"note":NOTE,"built":row["time"],"latest":row,"history":[row],"files":{FILE:{"sha256":"0"*64,"bytes":1}},"backlog":[]}
        with self.assertRaises(ValueError):validate(d)
if __name__=="__main__":unittest.main()
