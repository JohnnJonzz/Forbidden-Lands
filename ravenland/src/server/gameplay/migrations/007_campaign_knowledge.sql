-- Explicit adoption only; canon stays in campaign_memories and events in Session.journal.
CREATE TABLE phase7_knowledge_settings(campaign_id TEXT PRIMARY KEY,adopted_at TEXT NOT NULL);
CREATE TABLE phase7_knowledge_captures(campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,turn_id TEXT NOT NULL,result_json TEXT NOT NULL,PRIMARY KEY(campaign_id,run_id,turn_id));
CREATE TABLE phase7_situations(campaign_id TEXT PRIMARY KEY,run_id TEXT NOT NULL,source_message_id TEXT NOT NULL,scene_ref TEXT NOT NULL,summary_json TEXT NOT NULL,revision INTEGER NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE phase7_knowledge_commands(campaign_id TEXT NOT NULL,operation_id TEXT NOT NULL,fingerprint TEXT NOT NULL,result_json TEXT NOT NULL,PRIMARY KEY(campaign_id,operation_id));
CREATE TABLE phase7_knowledge_audit(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,entry_id TEXT NOT NULL,kind TEXT NOT NULL,before_json TEXT,after_json TEXT,actor_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL);
