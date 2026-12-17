CREATE TYPE "PlatformRole" AS ENUM ('user', 'admin', 'super_admin');
ALTER TABLE "User"
  ADD COLUMN "platformRole" "PlatformRole" NOT NULL DEFAULT 'user',
  ADD COLUMN "accountDisabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "createdById" TEXT;
UPDATE "User" SET "platformRole" = 'admin' WHERE "platformAdmin" = true;
ALTER TABLE "User" ADD CONSTRAINT "User_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_platform_role_consistent" CHECK ("platformAdmin" = ("platformRole" <> 'user'));
CREATE INDEX "User_platformRole_accountDisabled_idx" ON "User"("platformRole", "accountDisabled");
