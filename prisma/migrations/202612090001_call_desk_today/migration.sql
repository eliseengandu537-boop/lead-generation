-- Call desk Today / Clients / KPIs: booking confirmations, held-and-billable outcomes,
-- discovery calls read from Calendly, KPI targets and a per-client work log.
-- Table-level tenant grants and row policies already cover the new columns.
ALTER TABLE "PlatformBooking"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'MONETTIC',
  ADD COLUMN "externalId" TEXT,
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "confirmedById" TEXT,
  ADD COLUMN "billable" BOOLEAN;
CREATE UNIQUE INDEX "PlatformBooking_workspaceId_externalId_key" ON "PlatformBooking"("workspaceId", "externalId");

ALTER TABLE "PlatformProspectingConfig"
  ADD COLUMN "encryptedCalendlyToken" TEXT,
  ADD COLUMN "calendlySyncedAt" TIMESTAMP(3),
  ADD COLUMN "calendlyError" TEXT,
  ADD COLUMN "kpiTargets" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "PlatformOrganization" ADD COLUMN "workLog" JSONB NOT NULL DEFAULT '[]';
