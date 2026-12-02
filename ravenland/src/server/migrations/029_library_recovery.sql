-- Recovery provenance only; campaign snapshots and assets are never replaced.
CREATE TABLE library_recovery_jobs(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL,plan_hash TEXT NOT NULL UNIQUE,report_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE library_recovery_records(origin_key TEXT PRIMARY KEY,kind TEXT NOT NULL,source_id TEXT NOT NULL,destination_id TEXT NOT NULL,content_hash TEXT NOT NULL,job_id TEXT NOT NULL REFERENCES library_recovery_jobs(id));
-- Explicit own-campaign links can keep imported house rules available but inactive.
-- Existing owned rules have no such link and retain their established applicability.
DROP VIEW applicable_curated_rules;
DROP VIEW available_curated_rules;
CREATE VIEW available_curated_rules AS
 SELECT d.*,d.rowid AS rowid,d.campaign_id AS owner_campaign_id,
 CASE WHEN d.document_type='House Rule' THEN COALESCE((SELECT l.active_override FROM campaign_curated_rules l WHERE l.campaign_id=d.campaign_id AND l.document_id=d.id),1) ELSE 1 END AS applicable FROM curated_rules d
 UNION ALL
 SELECT d.id,l.campaign_id,d.title,d.topic,d.document_type,d.visibility,d.body,d.source_reference,d.override_scope,d.created_at,d.updated_at,d.revision,d.primary_topic,d.tags,d.description,d.rowid,d.campaign_id,
 CASE WHEN d.document_type='House Rule' THEN l.active_override ELSE 1 END
 FROM curated_rules d JOIN campaign_curated_rules l ON l.document_id=d.id WHERE l.campaign_id<>d.campaign_id;
CREATE VIEW applicable_curated_rules AS SELECT * FROM available_curated_rules WHERE applicable=1;
