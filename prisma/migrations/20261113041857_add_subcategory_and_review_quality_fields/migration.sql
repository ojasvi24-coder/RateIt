-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "subcategory" TEXT;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "helpfulVotes" INTEGER,
ADD COLUMN     "qualityScore" DOUBLE PRECISION,
ADD COLUMN     "verifiedPurchase" BOOLEAN;
