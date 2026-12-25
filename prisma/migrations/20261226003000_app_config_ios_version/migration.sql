-- AlterTable
ALTER TABLE "AppConfig" ADD COLUMN "minIosVersion" TEXT NOT NULL DEFAULT '1.0';
ALTER TABLE "AppConfig" ADD COLUMN "latestIosVersionName" TEXT;
