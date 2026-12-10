-- Creator Program compensation copy now covers live streaming of 20 clothes.
ALTER TABLE "VcpApplication" ALTER COLUMN "expectedCompensation" SET DEFAULT '₹1,000 - ₹2,000 / live streaming of 20 clothes';

UPDATE "VcpApplication"
SET "expectedCompensation" = REPLACE("expectedCompensation", 'live streaming of 10 clothes', 'live streaming of 20 clothes')
WHERE "expectedCompensation" LIKE '%live streaming of 10 clothes%';
