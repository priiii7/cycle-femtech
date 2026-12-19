-- CreateTable
CREATE TABLE "ShareGrant" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "nonce" TEXT,
    "ct" TEXT,
    "labelNonce" TEXT,
    "labelCt" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ShareGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShareAccess" (
    "id" UUID NOT NULL,
    "grantId" UUID NOT NULL,
    "accessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "viewerHash" TEXT NOT NULL,
    "client" TEXT NOT NULL,

    CONSTRAINT "ShareAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShareGrant_tokenHash_key" ON "ShareGrant"("tokenHash");

-- CreateIndex
CREATE INDEX "ShareGrant_userId_createdAt_idx" ON "ShareGrant"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ShareGrant_expiresAt_idx" ON "ShareGrant"("expiresAt");

-- CreateIndex
CREATE INDEX "ShareAccess_grantId_accessedAt_idx" ON "ShareAccess"("grantId", "accessedAt");

-- AddForeignKey
ALTER TABLE "ShareGrant" ADD CONSTRAINT "ShareGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareAccess" ADD CONSTRAINT "ShareAccess_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "ShareGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
