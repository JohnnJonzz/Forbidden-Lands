-- Fresh clean profiles only. No conversion of existing campaigns.
CREATE TABLE phase72_commands(campaign_id TEXT NOT NULL,operation_id TEXT NOT NULL,fingerprint TEXT NOT NULL,result_json TEXT NOT NULL,PRIMARY KEY(campaign_id,operation_id));
CREATE TABLE phase72_audit(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL,actor_id TEXT NOT NULL,operation TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL);
