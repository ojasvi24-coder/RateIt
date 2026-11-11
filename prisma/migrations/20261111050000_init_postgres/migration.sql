-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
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
    "priceObservedAt" TIMESTAMP(3),
    "retailerRatingAverage" DOUBLE PRECISION,
    "retailerRatingCount" INTEGER,
    "retailerRatingSource" TEXT,
    "retailerRatingObservedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductIdentifier" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "ProductIdentifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductImage" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "attribution" TEXT,
    "sourceUrl" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sourceProvider" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'marketplace',
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "externalReviewId" TEXT,
    "externalProductId" TEXT,
    "rating" DOUBLE PRECISION,
    "ratingScale" DOUBLE PRECISION,
    "text" TEXT NOT NULL,
    "disclosure" TEXT NOT NULL DEFAULT 'none_stated',
    "reviewerContextTagsJson" TEXT NOT NULL DEFAULT '[]',
    "publishedAt" TIMESTAMP(3),
    "ingestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contentHash" TEXT NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewAttributeMention" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "attribute" TEXT NOT NULL,
    "polarity" TEXT NOT NULL,
    "note" TEXT NOT NULL,

    CONSTRAINT "ReviewAttributeMention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewMedia" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'customer_photo',
    "attribution" TEXT,
    "sourceUrl" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ReviewMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionRun" (
    "id" TEXT NOT NULL,
    "adapter" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sourceRef" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "itemsFound" INTEGER NOT NULL DEFAULT 0,
    "itemsImported" INTEGER NOT NULL DEFAULT 0,
    "itemsDuplicate" INTEGER NOT NULL DEFAULT 0,
    "itemsUnmatched" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,

    CONSTRAINT "IngestionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionIssue" (
    "id" TEXT NOT NULL,
    "ingestionRunId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "rawPayload" TEXT NOT NULL,
    "productId" TEXT,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestionIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAiSummary" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "reviewCountAtGen" INTEGER NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAiSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceRule" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "storageAllowed" BOOLEAN NOT NULL DEFAULT true,
    "displayAllowed" BOOLEAN NOT NULL DEFAULT true,
    "aiProcessingAllowed" BOOLEAN NOT NULL DEFAULT true,
    "retentionNote" TEXT NOT NULL,
    "refreshNote" TEXT NOT NULL,
    "deletionNote" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatasetImportCheckpoint" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "split" TEXT NOT NULL,
    "lastOffset" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DatasetImportCheckpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatasetImportRecord" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "split" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "externalId" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "sentimentLabel" TEXT,
    "productSlug" TEXT,
    "matchConfidence" DOUBLE PRECISION,
    "publishedReviewId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DatasetImportRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackSubmission" (
    "id" TEXT NOT NULL,
    "whatYouBought" TEXT NOT NULL,
    "whereYouResearched" TEXT NOT NULL,
    "whatWasConfusing" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");

-- CreateIndex
CREATE INDEX "Product_category_status_idx" ON "Product"("category", "status");

-- CreateIndex
CREATE INDEX "Product_dataOrigin_availabilityCountry_status_idx" ON "Product"("dataOrigin", "availabilityCountry", "status");

-- CreateIndex
CREATE INDEX "ProductIdentifier_productId_idx" ON "ProductIdentifier"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductIdentifier_type_value_key" ON "ProductIdentifier"("type", "value");

-- CreateIndex
CREATE INDEX "ProductImage_productId_idx" ON "ProductImage"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "Review_contentHash_key" ON "Review"("contentHash");

-- CreateIndex
CREATE INDEX "Review_productId_idx" ON "Review"("productId");

-- CreateIndex
CREATE INDEX "Review_sourceProvider_idx" ON "Review"("sourceProvider");

-- CreateIndex
CREATE UNIQUE INDEX "Review_sourceProvider_externalReviewId_key" ON "Review"("sourceProvider", "externalReviewId");

-- CreateIndex
CREATE INDEX "ReviewAttributeMention_reviewId_idx" ON "ReviewAttributeMention"("reviewId");

-- CreateIndex
CREATE INDEX "ReviewAttributeMention_attribute_idx" ON "ReviewAttributeMention"("attribute");

-- CreateIndex
CREATE INDEX "ReviewMedia_reviewId_idx" ON "ReviewMedia"("reviewId");

-- CreateIndex
CREATE INDEX "IngestionRun_adapter_idx" ON "IngestionRun"("adapter");

-- CreateIndex
CREATE INDEX "IngestionIssue_ingestionRunId_idx" ON "IngestionIssue"("ingestionRunId");

-- CreateIndex
CREATE INDEX "IngestionIssue_resolved_idx" ON "IngestionIssue"("resolved");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAiSummary_productId_key" ON "ProductAiSummary"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceRule_provider_key" ON "SourceRule"("provider");

-- CreateIndex
CREATE UNIQUE INDEX "DatasetImportCheckpoint_source_datasetId_config_split_key" ON "DatasetImportCheckpoint"("source", "datasetId", "config", "split");

-- CreateIndex
CREATE UNIQUE INDEX "DatasetImportRecord_externalId_key" ON "DatasetImportRecord"("externalId");

-- CreateIndex
CREATE INDEX "DatasetImportRecord_source_datasetId_config_split_idx" ON "DatasetImportRecord"("source", "datasetId", "config", "split");

-- CreateIndex
CREATE INDEX "DatasetImportRecord_source_publishedReviewId_idx" ON "DatasetImportRecord"("source", "publishedReviewId");

-- AddForeignKey
ALTER TABLE "ProductIdentifier" ADD CONSTRAINT "ProductIdentifier_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewAttributeMention" ADD CONSTRAINT "ReviewAttributeMention_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewMedia" ADD CONSTRAINT "ReviewMedia_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionIssue" ADD CONSTRAINT "IngestionIssue_ingestionRunId_fkey" FOREIGN KEY ("ingestionRunId") REFERENCES "IngestionRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAiSummary" ADD CONSTRAINT "ProductAiSummary_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

