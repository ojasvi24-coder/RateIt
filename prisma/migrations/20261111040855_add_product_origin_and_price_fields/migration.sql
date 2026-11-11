-- AlterTable
ALTER TABLE "ReviewMedia" ADD COLUMN "attribution" TEXT;
ALTER TABLE "ReviewMedia" ADD COLUMN "sourceUrl" TEXT;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Product" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "priceText" TEXT,
    "specsJson" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "dataOrigin" TEXT NOT NULL DEFAULT 'real_import',
    "availabilityCountry" TEXT,
    "priceCurrency" TEXT,
    "priceAmountCents" INTEGER,
    "priceObservedAt" DATETIME,
    "retailerRatingAverage" REAL,
    "retailerRatingCount" INTEGER,
    "retailerRatingSource" TEXT,
    "retailerRatingObservedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Product" ("brand", "category", "createdAt", "id", "name", "priceText", "slug", "specsJson", "status", "summary", "updatedAt") SELECT "brand", "category", "createdAt", "id", "name", "priceText", "slug", "specsJson", "status", "summary", "updatedAt" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");
CREATE INDEX "Product_category_status_idx" ON "Product"("category", "status");
CREATE INDEX "Product_dataOrigin_availabilityCountry_status_idx" ON "Product"("dataOrigin", "availabilityCountry", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
