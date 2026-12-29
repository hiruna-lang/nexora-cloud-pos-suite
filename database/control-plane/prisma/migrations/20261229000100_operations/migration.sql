ALTER TABLE "servers" ADD COLUMN "deploymentLimit" INTEGER CHECK ("deploymentLimit" BETWEEN 1 AND 10000);

CREATE TABLE "operational_events" (
  "id" TEXT PRIMARY KEY,
  "requestId" TEXT NOT NULL UNIQUE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('INCIDENT','MAINTENANCE')),
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "severity" TEXT NOT NULL CHECK ("severity" IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  "serverId" TEXT NOT NULL REFERENCES "servers"("id") ON UPDATE CASCADE,
  "status" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "createdBy" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK (("kind" = 'INCIDENT' AND "startsAt" IS NULL AND "endsAt" IS NULL
          AND "status" IN ('OPEN','INVESTIGATING','MITIGATED','RESOLVED'))
      OR ("kind" = 'MAINTENANCE' AND "startsAt" IS NOT NULL AND "endsAt" IS NOT NULL
          AND "startsAt" < "endsAt" AND "status" IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED')))
);
CREATE INDEX "operational_events_status_updatedAt_idx" ON "operational_events" ("status","updatedAt");
CREATE INDEX "operational_events_serverId_updatedAt_idx" ON "operational_events" ("serverId","updatedAt");
