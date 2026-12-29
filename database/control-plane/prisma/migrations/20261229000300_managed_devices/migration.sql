CREATE TABLE "managed_devices" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "environment" "TenantEnvironment" NOT NULL,
  "branchId" TEXT NOT NULL,
  "terminalId" TEXT NOT NULL,
  "printerId" TEXT,
  "name" TEXT NOT NULL,
  "pairingDigest" TEXT UNIQUE,
  "pairingExpiresAt" TIMESTAMP(3),
  "credentialDigest" TEXT UNIQUE,
  "pairedAt" TIMESTAMP(3),
  "lastSeenAt" TIMESTAMP(3),
  "bridgeVersion" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "one_current_device_per_terminal" ON "managed_devices" ("tenantId","terminalId") WHERE "revokedAt" IS NULL;
CREATE INDEX "managed_devices_tenantId_branchId_createdAt_idx" ON "managed_devices" ("tenantId","branchId","createdAt");
CREATE TABLE "device_activity" (
  "id" TEXT PRIMARY KEY,
  "deviceId" TEXT NOT NULL REFERENCES "managed_devices"("id") ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "device_activity_deviceId_createdAt_idx" ON "device_activity" ("deviceId","createdAt");
