-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "eligibilityCheckedAt" TIMESTAMP(3),
ADD COLUMN     "qualifyingReviewCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ProductImage" ADD COLUMN     "broken" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "checkNote" TEXT,
ADD COLUMN     "checkedAt" TIMESTAMP(3);
