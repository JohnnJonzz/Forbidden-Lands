-- Explicit profile upgrade only. Installing this schema never resolves historical rolls.
CREATE TABLE phase7_quarter_settings(campaign_id TEXT PRIMARY KEY REFERENCES phase7_campaigns(campaign_id),auto_complete INTEGER NOT NULL DEFAULT 0);
CREATE TABLE phase7_quarter_decisions(campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,activity_id TEXT NOT NULL,decision_key TEXT NOT NULL,payload_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(activity_id,decision_key));
CREATE TABLE phase7_effects(campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,activity_id TEXT NOT NULL,effect_key TEXT NOT NULL,payload_json TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(activity_id,effect_key));
CREATE TABLE phase7_completions(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,activity_id TEXT NOT NULL UNIQUE,packet_json TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE phase7_quarter_commands(campaign_id TEXT NOT NULL,operation_id TEXT NOT NULL,fingerprint TEXT NOT NULL,result_json TEXT NOT NULL,PRIMARY KEY(campaign_id,operation_id));
CREATE TABLE phase7_transition_narrations(completion_id TEXT PRIMARY KEY REFERENCES phase7_completions(id),status TEXT NOT NULL,text TEXT NOT NULL,model_calls INTEGER NOT NULL DEFAULT 0);
CREATE TABLE phase7_injury_audit(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,character_id TEXT NOT NULL,injury_id TEXT NOT NULL,kind TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,reason TEXT NOT NULL,actor_id TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE phase7_quarter_enrollment(activity_id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,authorized_by TEXT NOT NULL,context_json TEXT NOT NULL);
ALTER TABLE phase7_quarter_settings ADD COLUMN authorized_by TEXT;
DROP INDEX phase7_active_procedure;
CREATE UNIQUE INDEX phase7_active_procedure ON phase7_roll_requests(activity_id,json_extract(state_json,'$.characterId'),json_extract(state_json,'$.procedure'),COALESCE(json_extract(state_json,'$.dependencyId'),'')) WHERE json_extract(state_json,'$.status')<>'superseded';
CREATE TABLE phase7_conditions(campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,character_id TEXT NOT NULL,condition_key TEXT NOT NULL,state_json TEXT NOT NULL,PRIMARY KEY(campaign_id,run_id,character_id,condition_key));
