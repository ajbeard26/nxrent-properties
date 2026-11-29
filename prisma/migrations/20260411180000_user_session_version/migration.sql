-- Invalidate JWTs on password change / sign-out-everywhere via sessionVersion in token vs DB.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
