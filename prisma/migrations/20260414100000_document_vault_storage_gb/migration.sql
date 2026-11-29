-- Replace file-pack counter with purchased extra storage (gigabytes).
ALTER TABLE "SalonOwner" ADD COLUMN "documentVaultExtraStorageGb" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SalonOwner" DROP COLUMN "documentVaultAddonPacks";
