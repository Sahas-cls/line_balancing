-- AlterTable
ALTER TABLE `styles` ADD COLUMN `planned_operators` SMALLINT NULL,
    ADD COLUMN `planned_helpers` SMALLINT NULL;

-- AlterTable
ALTER TABLE `operations` ADD COLUMN `in_line_smv` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `req_employees` DECIMAL(5, 2) NULL,
    ADD COLUMN `req_machines` SMALLINT NULL;

-- Existing bulletins: sewing operations count in the line SMV. Helpers listed between them are marked on the next import.
UPDATE `operations` SET `in_line_smv` = true WHERE `category` = 'SEWING';
