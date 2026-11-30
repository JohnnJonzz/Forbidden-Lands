-- Drafts and generation leases are separate from permanent Journal accounts.
CREATE TABLE phase7_chronicles(campaign_id TEXT NOT NULL,date_key TEXT NOT NULL,state_json TEXT NOT NULL,PRIMARY KEY(campaign_id,date_key));
CREATE TABLE phase7_chronicle_generations(campaign_id TEXT NOT NULL,operation_id TEXT NOT NULL,date_key TEXT NOT NULL,fingerprint TEXT NOT NULL,status TEXT NOT NULL,lease_until INTEGER NOT NULL,result_json TEXT,PRIMARY KEY(campaign_id,operation_id));
CREATE UNIQUE INDEX phase7_one_chronicle_generation ON phase7_chronicle_generations(campaign_id,date_key) WHERE status='processing';
