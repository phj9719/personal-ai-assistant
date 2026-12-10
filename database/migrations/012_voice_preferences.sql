BEGIN;
ALTER TABLE workspace_documents
  DROP CONSTRAINT workspace_documents_domain_check,
  DROP CONSTRAINT workspace_documents_check,
  ADD CONSTRAINT workspace_documents_domain_check
    CHECK (domain IN ('records','utilities','finance','memories','theme','settlements','baseball','life','subscriptions','calendar','voice')),
  ADD CONSTRAINT workspace_documents_check CHECK (
    (domain IN ('records','utilities','finance','baseball','life','subscriptions','voice') AND jsonb_typeof(payload) = 'object')
    OR (domain IN ('memories','settlements') AND jsonb_typeof(payload) = 'array')
    OR (domain = 'theme' AND payload IN ('"light"'::jsonb,'"dark"'::jsonb))
    OR (domain = 'calendar' AND jsonb_typeof(payload) = 'object'
        AND payload ? 'showHolidays' AND jsonb_typeof(payload->'showHolidays') = 'boolean')
  );
COMMIT;
