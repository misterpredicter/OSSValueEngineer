-- OpenValue — Postgres Row-Level Security (CA2). NOT run on SQLite.
--
-- Apply AFTER `prisma migrate deploy` when the datasource provider is "postgresql"
-- (see docs/postgres-switch.md). This is defense-in-depth BEHIND the application's
-- TenantRepo scoping: even a raw SQL client is confined to one workspace per session.
--
-- Contract: the application sets `app.workspace_id` per connection/transaction to the
-- caller's authoritative workspaceId (from the AuthContext, never from client input):
--
--     SET app.workspace_id = '<workspaceId>';
--     -- ... queries ...
--
-- Every tenant-scoped table gets a USING + WITH CHECK policy on workspaceId, so reads
-- can never see another tenant's rows and writes can never stamp a foreign workspaceId.
-- A cross-tenant read simply returns zero rows (matching the app's 404-not-403 rule).
--
-- Child tables keyed only by a parent id (Subtotal, Total, Phase, InvestmentFee,
-- CalculationGlobalInput, TeamMembership, UseCaseProperty, PropertyValue, ...) are
-- reached only via their tenant-scoped parent, which the app proves first; they are not
-- listed here. Promote them to RLS via a join policy if raw multi-tenant SQL access is
-- ever granted directly to those tables.

-- Helper: current session workspace, empty string if unset (which then matches nothing).
CREATE OR REPLACE FUNCTION app_current_workspace() RETURNS text AS $$
  SELECT COALESCE(current_setting('app.workspace_id', true), '');
$$ LANGUAGE sql STABLE;

DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'User','Team','Session','AclEntry','Account','Opportunity','ValueFramework',
    'PropertyCategory','Calculation','CalcInput','GlobalInput','RoiGuardrail',
    'SupportingContent','BusinessCase','Scenario','UseCaseCard','Comment',
    'Measurement','Milestone','BusinessCaseSummary','SharedLink','ExternalCollaborator',
    'OAuthClient','AccessToken','RefreshToken','IdempotencyKey','Integration','Secret',
    'WarehouseSource','WarehouseMetricMapping','ByomServer','MockCrmWriteBack','SyncRun',
    'ExportJob','WebhookEndpoint','AgentSession','ProposedChange','AuditEvent','DomainEvent'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I;', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING ("workspaceId" = app_current_workspace())
         WITH CHECK ("workspaceId" = app_current_workspace());', t);
  END LOOP;
END $$;

-- Note: the `Workspace` table itself is intentionally NOT under per-row workspace RLS
-- (a row's own id IS the tenant); restrict it with a separate grant/policy if raw SQL
-- access to the workspace registry must be limited.
