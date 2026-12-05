import unittest
from operational_acceptance import verdict,cycle_reason

class OperationalAcceptanceTests(unittest.TestCase):
    def good(self):
        return dict(archive="consistent",scenario_workspace_present=True,calculated_scenarios=2,
                    research_tasks=8,research_evidence_found=8,cloud_archive_integrity="verified",
                    cloud_gateway="alive",cloud_inference_enabled=True,cloud_last_cycle_status="generated",
                    cloud_latest_cycle_has_archived_draft=True,cloud_retained_drafts=1)
    def test_live_gateway_is_not_autonomous_cycle(self):
        r=self.good()
        r.update(cloud_last_cycle_status="unavailable_or_rejected",cloud_latest_cycle_has_archived_draft=False,cloud_retained_drafts=0)
        v=verdict(r)
        self.assertEqual(v["observational_status"],"blocked")
        self.assertEqual(v["blocking_observations"],["cloud_cycle"])
    def test_success_is_not_release_certification(self):
        v=verdict(self.good())
        self.assertEqual(v["observational_status"],"observed_conditions_met")
        self.assertFalse(v["release_certified"])
        self.assertFalse(v["interactive_inference_quality_verified"])
        self.assertFalse(v["joint_plan_feasibility_established"])
    def test_missing_and_mixed_observations(self):
        self.assertEqual(len(verdict({})["blocking_observations"]),6)
        self.assertIn("published_archive",verdict(dict(self.good(),site_observation_error="ValueError"))["blocking_observations"])
        self.assertIn("research_evidence",verdict(dict(self.good(),research_tasks=0,research_evidence_found=0))["blocking_observations"])
    def test_reason_allowlist(self):
        self.assertEqual(cycle_reason({"status":"unavailable_or_rejected","reason":"invalid_draft_content"}),"invalid_draft_content")
        self.assertEqual(cycle_reason({"status":"unavailable_or_rejected","reason":"raw private error"}),"unspecified")
        self.assertIsNone(cycle_reason({"status":"generated"}))

if __name__=="__main__":unittest.main()
