CREATE TABLE narrative_encounter_history (
 campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 trigger_key TEXT NOT NULL,
 state_json TEXT NOT NULL,
 PRIMARY KEY(campaign_id,id),
 UNIQUE(campaign_id,trigger_key)
);
-- Private operational entropy, not a campaign event or player-visible setting.
INSERT INTO application_meta(key,value) VALUES ('encounter_entropy_v1',lower(hex(randomblob(32)))) ON CONFLICT(key) DO NOTHING;
