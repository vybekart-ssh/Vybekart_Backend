-- Vybekart Creator Program (VCP) — idempotent (safe if partially applied)

DO $$ BEGIN
  CREATE TYPE "VcpApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "VcpAppointmentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "AppConfig"
  ADD COLUMN IF NOT EXISTS "vcpEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "VcpApplication" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "age" INTEGER NOT NULL,
  "mobileWhatsapp" TEXT NOT NULL,
  "currentLocation" TEXT NOT NULL,
  "instagramId" TEXT NOT NULL,
  "instagramProfileLink" TEXT NOT NULL,
  "brandCollaborationsBefore" BOOLEAN NOT NULL,
  "comfortableTryingOutfits" BOOLEAN NOT NULL,
  "comfortableHostingLive" BOOLEAN NOT NULL,
  "availableVisitStore" BOOLEAN NOT NULL,
  "expectedCompensation" TEXT NOT NULL DEFAULT '₹1,000 - ₹2,000 / live streaming of 10 clothes',
  "status" "VcpApplicationStatus" NOT NULL DEFAULT 'PENDING',
  "adminNote" TEXT,
  "rejectionReason" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decidedByAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VcpApplication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VcpApplication_userId_key" ON "VcpApplication"("userId");
CREATE INDEX IF NOT EXISTS "VcpApplication_status_createdAt_idx" ON "VcpApplication"("status", "createdAt");

DO $$ BEGIN
  ALTER TABLE "VcpApplication"
    ADD CONSTRAINT "VcpApplication_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "VcpCreatorAppointment" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "creatorUserId" TEXT NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "location" TEXT,
  "notes" TEXT,
  "status" "VcpAppointmentStatus" NOT NULL DEFAULT 'PENDING',
  "adminNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decidedByAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VcpCreatorAppointment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VcpCreatorAppointment_sellerId_scheduledAt_idx"
  ON "VcpCreatorAppointment"("sellerId", "scheduledAt");
CREATE INDEX IF NOT EXISTS "VcpCreatorAppointment_applicationId_status_idx"
  ON "VcpCreatorAppointment"("applicationId", "status");
CREATE INDEX IF NOT EXISTS "VcpCreatorAppointment_status_createdAt_idx"
  ON "VcpCreatorAppointment"("status", "createdAt");

DO $$ BEGIN
  ALTER TABLE "VcpCreatorAppointment"
    ADD CONSTRAINT "VcpCreatorAppointment_sellerId_fkey"
    FOREIGN KEY ("sellerId") REFERENCES "Seller"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "VcpCreatorAppointment"
    ADD CONSTRAINT "VcpCreatorAppointment_applicationId_fkey"
    FOREIGN KEY ("applicationId") REFERENCES "VcpApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "VcpCreatorAppointment"
    ADD CONSTRAINT "VcpCreatorAppointment_creatorUserId_fkey"
    FOREIGN KEY ("creatorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "VcpCreatorAppointment"
    ADD CONSTRAINT "VcpCreatorAppointment_decidedByAdminId_fkey"
    FOREIGN KEY ("decidedByAdminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
