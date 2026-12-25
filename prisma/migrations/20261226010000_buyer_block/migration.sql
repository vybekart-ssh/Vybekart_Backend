-- CreateTable
CREATE TABLE "BuyerBlock" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BuyerBlock_buyerId_sellerId_key" ON "BuyerBlock"("buyerId", "sellerId");

-- CreateIndex
CREATE INDEX "BuyerBlock_sellerId_idx" ON "BuyerBlock"("sellerId");

-- AddForeignKey
ALTER TABLE "BuyerBlock" ADD CONSTRAINT "BuyerBlock_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "Buyer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerBlock" ADD CONSTRAINT "BuyerBlock_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "Seller"("id") ON DELETE CASCADE ON UPDATE CASCADE;
