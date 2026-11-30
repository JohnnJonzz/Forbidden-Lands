-- Explicit, backup-verified adoption. Existing sessions, dice and books are unchanged.
CREATE TABLE phase7_gm_settings(campaign_id TEXT PRIMARY KEY,adopted_at TEXT NOT NULL);
CREATE TABLE phase7_gm_turns(sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,campaign_id TEXT NOT NULL,run_id TEXT NOT NULL,kind TEXT NOT NULL,player_id TEXT NOT NULL,character_id TEXT NOT NULL,fingerprint TEXT NOT NULL,status TEXT NOT NULL,scene_json TEXT NOT NULL,result_json TEXT,model_calls INTEGER NOT NULL DEFAULT 0,context_bytes INTEGER NOT NULL DEFAULT 0,provider_kind TEXT NOT NULL DEFAULT 'none',lease_until INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX phase7_one_gm_response ON phase7_gm_turns(campaign_id) WHERE status='processing';
