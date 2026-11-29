-- CreateTable
CREATE TABLE `FoundingOfferBlock` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(320) NOT NULL,
    `ownerId` VARCHAR(191) NULL,
    `salonName` VARCHAR(255) NULL,
    `reason` VARCHAR(64) NOT NULL DEFAULT 'workspace_closed',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `FoundingOfferBlock_email_key`(`email`),
    INDEX `FoundingOfferBlock_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
