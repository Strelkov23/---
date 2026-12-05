"""Explicit evidence verdict for the read-only operational observation.
A successful observer job is not a successful cloud research cycle.
"""
FAILURE_REASONS=frozenset((
    "input_budget","rate_limited","gateway_rejected","gateway_unavailable",
    "gateway_disabled","gateway_not_found","gateway_forbidden",
    "gateway_preflight_forbidden","gateway_inference_forbidden","gateway_status_invalid",
    "timeout","incomplete_response","invalid_response","invalid_envelope",
    "invalid_draft_json","invalid_draft_schema","invalid_draft_reference",
    "invalid_draft_content","unexpected_failure",
))

def cycle_reason(cycle):
    if not isinstance(cycle,dict) or cycle.get("status")!="unavailable_or_rejected":
        return None
    reason=cycle.get("reason")
    return reason if isinstance(reason,str) and reason in FAILURE_REASONS else "unspecified"

def verdict(report):
    checks={
        "published_archive":report.get("archive")=="consistent" and not report.get("site_observation_error"),
        "scenario_workspace":report.get("scenario_workspace_present") is True and report.get("calculated_scenarios")==2,
        "research_evidence":type(report.get("research_tasks")) is int and report["research_tasks"]>0 and report.get("research_evidence_found")==report["research_tasks"],
        "cloud_archive":report.get("cloud_archive_integrity")=="verified",
        "cloud_gateway":report.get("cloud_gateway")=="alive" and report.get("cloud_inference_enabled") is True,
        "cloud_cycle":report.get("cloud_last_cycle_status")=="generated" and report.get("cloud_latest_cycle_has_archived_draft") is True and type(report.get("cloud_retained_drafts")) is int and report["cloud_retained_drafts"]>0,
    }
    blocked=[key for key,ok in checks.items() if not ok]
    return {"schema":1,"checks":checks,"blocking_observations":blocked,
            "observational_status":"blocked" if blocked else "observed_conditions_met",
            "release_certified":False,"interactive_inference_quality_verified":False,
            "joint_plan_feasibility_established":False,
            "note":"Read-only observation, not proof of scientific validity, inference quality or exact deployment of the candidate revision."}
