-- Structured fabric fields for seller listings. Existing products stay null.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "materialComposition" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "materialCompositionSubtype" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "fabricType" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "fabricTypeSubtype" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "textileTradition" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "textileTraditionSubtype" TEXT;
