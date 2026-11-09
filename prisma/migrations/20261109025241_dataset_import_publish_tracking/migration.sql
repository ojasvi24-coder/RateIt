-- AlterTable
ALTER TABLE "DatasetImportRecord" ADD COLUMN "publishedAt" DATETIME;
ALTER TABLE "DatasetImportRecord" ADD COLUMN "publishedReviewId" TEXT;

-- CreateIndex
CREATE INDEX "DatasetImportRecord_source_publishedReviewId_idx" ON "DatasetImportRecord"("source", "publishedReviewId");
