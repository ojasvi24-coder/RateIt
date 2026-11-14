-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "reviewVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "authorKey" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'published',
ADD COLUMN     "updatedAt" TIMESTAMP(3);

-- CreateIndex: one community review per product per author (nulls, i.e. imported reviews, never collide)
CREATE UNIQUE INDEX "Review_productId_authorKey_key" ON "Review"("productId", "authorKey");

-- Source rule for reviews written on this site (stored, shown, and readable by the AI features)
INSERT INTO "SourceRule" ("id", "provider", "storageAllowed", "displayAllowed", "aiProcessingAllowed", "retentionNote", "refreshNote", "deletionNote", "updatedAt")
VALUES ('rule-rateit-community', 'rateit_community', true, true, true,
  'Reviews written by visitors on this site. Kept until the author deletes them or a moderator hides them.',
  'Written only when a visitor submits one; never imported or refreshed.',
  'The author can delete their own review at any time; a moderator can hide any review.',
  CURRENT_TIMESTAMP)
ON CONFLICT ("provider") DO NOTHING;
