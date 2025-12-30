/*
  Warnings:

  - Added the required column `expiresAt` to the `RefreshToken` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE `DeviceAuthorization` ADD COLUMN `lastPolledAt` DATETIME(3) NULL,
    ADD COLUMN `pollingCount` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `RefreshToken` ADD COLUMN `expiresAt` DATETIME(3) NOT NULL,
    ADD COLUMN `lastUsedAt` DATETIME(3) NULL,
    ADD COLUMN `sessionId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Session` ADD COLUMN `deviceFingerprint` VARCHAR(191) NULL,
    ADD COLUMN `deviceName` VARCHAR(191) NULL,
    ADD COLUMN `lastActivityAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- CreateIndex
CREATE INDEX `DeviceAuthorization_deviceCode_idx` ON `DeviceAuthorization`(`deviceCode`);

-- CreateIndex
CREATE INDEX `DeviceAuthorization_userCode_idx` ON `DeviceAuthorization`(`userCode`);

-- CreateIndex
CREATE INDEX `RefreshToken_sessionId_idx` ON `RefreshToken`(`sessionId`);

-- CreateIndex
CREATE INDEX `Session_deviceFingerprint_idx` ON `Session`(`deviceFingerprint`);

-- AddForeignKey
ALTER TABLE `RefreshToken` ADD CONSTRAINT `RefreshToken_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `Session`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER TABLE `RefreshToken` RENAME INDEX `RefreshToken_userId_fkey` TO `RefreshToken_userId_idx`;
