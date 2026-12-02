/*
  Warnings:

  - You are about to drop the column `ie_manager` on the `factories` table. All the data in the column will be lost.
  - Added the required column `callingName` to the `operators` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE `factories` DROP COLUMN `ie_manager`;

-- AlterTable
ALTER TABLE `operators` ADD COLUMN `callingName` VARCHAR(70) NOT NULL;

-- Note: the init migration's foreign keys were re-added here while the dev database was MyISAM
-- (which ignores foreign keys). Those duplicates were removed; they fail on InnoDB (MySQL error 1826).
