-- CreateTable
CREATE TABLE "SourceRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "storageAllowed" BOOLEAN NOT NULL DEFAULT true,
    "displayAllowed" BOOLEAN NOT NULL DEFAULT true,
    "aiProcessingAllowed" BOOLEAN NOT NULL DEFAULT true,
    "retentionNote" TEXT NOT NULL,
    "refreshNote" TEXT NOT NULL,
    "deletionNote" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceRule_provider_key" ON "SourceRule"("provider");
