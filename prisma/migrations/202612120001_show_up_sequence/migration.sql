-- Show-up emails (E1 to E5) for booked sales calls.
ALTER TABLE "PlatformBooking" ADD COLUMN "rescheduleUrl" TEXT NOT NULL DEFAULT '', ADD COLUMN "showUp" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "PlatformProspectingConfig" ADD COLUMN "showUp" JSONB NOT NULL DEFAULT '{}', ADD COLUMN "encryptedShowUpSender" TEXT;
CREATE TABLE "PlatformShowUpSend" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "bookingId" TEXT NOT NULL,
 "step" TEXT NOT NULL, "kind" TEXT NOT NULL DEFAULT 'LEAD',
 "callStartAt" TIMESTAMP(3) NOT NULL, "dueAt" TIMESTAMP(3) NOT NULL, "latestAt" TIMESTAMP(3) NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'SCHEDULED', "reason" TEXT, "toEmail" TEXT, "subject" TEXT, "videoVersion" TEXT,
 "rfcMessageId" TEXT, "links" JSONB NOT NULL DEFAULT '[]', "sentAt" TIMESTAMP(3), "claimedAt" TIMESTAMP(3),
 "attempts" INTEGER NOT NULL DEFAULT 0, "opens" INTEGER NOT NULL DEFAULT 0, "openedAt" TIMESTAMP(3), "clickedAt" TIMESTAMP(3),
 "clicks" JSONB NOT NULL DEFAULT '{}', "createdById" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 FOREIGN KEY ("workspaceId","bookingId") REFERENCES "PlatformBooking"("workspaceId","id") ON DELETE CASCADE,
 CHECK ("step" IN ('E1','E2','E3','E4','E5')), CHECK ("kind" IN ('LEAD','TEST'))
);
CREATE UNIQUE INDEX "PlatformShowUpSend_workspaceId_id_key" ON "PlatformShowUpSend"("workspaceId","id");
CREATE UNIQUE INDEX "PlatformShowUpSend_bookingId_step_callStartAt_kind_key" ON "PlatformShowUpSend"("bookingId","step","callStartAt","kind");
CREATE INDEX "PlatformShowUpSend_status_dueAt_idx" ON "PlatformShowUpSend"("status","dueAt");
CREATE INDEX "PlatformShowUpSend_workspaceId_bookingId_idx" ON "PlatformShowUpSend"("workspaceId","bookingId");
SELECT public.crm_install_tenant_rls();
