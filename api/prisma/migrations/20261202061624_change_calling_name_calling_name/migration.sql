/*
  Warnings:

  - You are about to drop the column `callingName` on the `operators` table. All the data in the column will be lost.
  - Added the required column `calling_name` to the `operators` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE `operators` DROP COLUMN `callingName`,
    ADD COLUMN `calling_name` VARCHAR(70) NOT NULL;

-- Note: the init migration's foreign keys were re-added here while the dev database was MyISAM
-- (which ignores foreign keys). Those duplicates were removed; they fail on InnoDB (MySQL error 1826).
