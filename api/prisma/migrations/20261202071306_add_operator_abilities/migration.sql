-- AlterTable
ALTER TABLE `operators` ADD COLUMN `machine_ability` TINYINT NOT NULL DEFAULT 0,
    ADD COLUMN `op_ability_a` TINYINT NOT NULL DEFAULT 0,
    ADD COLUMN `op_ability_b` TINYINT NOT NULL DEFAULT 0,
    ADD COLUMN `op_ability_c` TINYINT NOT NULL DEFAULT 0;

-- Note: the init migration's foreign keys were re-added here while the dev database was MyISAM
-- (which ignores foreign keys). Those duplicates were removed; they fail on InnoDB (MySQL error 1826).
