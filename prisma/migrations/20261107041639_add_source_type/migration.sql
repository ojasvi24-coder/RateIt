-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Review" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "sourceProvider" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'marketplace',
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "externalReviewId" TEXT,
    "externalProductId" TEXT,
    "rating" REAL,
    "ratingScale" REAL,
    "text" TEXT NOT NULL,
    "disclosure" TEXT NOT NULL DEFAULT 'none_stated',
    "reviewerContextTagsJson" TEXT NOT NULL DEFAULT '[]',
    "publishedAt" DATETIME,
    "ingestedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contentHash" TEXT NOT NULL,
    CONSTRAINT "Review_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Review" ("contentHash", "disclosure", "externalProductId", "externalReviewId", "id", "ingestedAt", "productId", "publishedAt", "rating", "ratingScale", "reviewerContextTagsJson", "sourceName", "sourceProvider", "sourceUrl", "text") SELECT "contentHash", "disclosure", "externalProductId", "externalReviewId", "id", "ingestedAt", "productId", "publishedAt", "rating", "ratingScale", "reviewerContextTagsJson", "sourceName", "sourceProvider", "sourceUrl", "text" FROM "Review";
DROP TABLE "Review";
ALTER TABLE "new_Review" RENAME TO "Review";
CREATE UNIQUE INDEX "Review_contentHash_key" ON "Review"("contentHash");
CREATE INDEX "Review_productId_idx" ON "Review"("productId");
CREATE INDEX "Review_sourceProvider_idx" ON "Review"("sourceProvider");
CREATE UNIQUE INDEX "Review_sourceProvider_externalReviewId_key" ON "Review"("sourceProvider", "externalReviewId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
