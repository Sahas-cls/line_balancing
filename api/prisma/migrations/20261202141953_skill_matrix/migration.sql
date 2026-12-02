-- AlterTable
ALTER TABLE `operators` DROP COLUMN `machine_ability`,
    DROP COLUMN `op_ability_a`,
    DROP COLUMN `op_ability_b`,
    DROP COLUMN `op_ability_c`;

-- CreateTable
CREATE TABLE `operation_grades` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(5) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `operation_grades_code_key`(`code`),
    INDEX `operation_grades_deleted_at_idx`(`deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_operations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `grade_id` INTEGER NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `skill_operations_deleted_at_idx`(`deleted_at`),
    UNIQUE INDEX `skill_operations_grade_id_name_key`(`grade_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `operator_machine_skills` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `operator_id` INTEGER NOT NULL,
    `machine_type_id` INTEGER NOT NULL,
    `level` TINYINT NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `operator_machine_skills_machine_type_id_idx`(`machine_type_id`),
    UNIQUE INDEX `operator_machine_skills_operator_id_machine_type_id_key`(`operator_id`, `machine_type_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `operator_operation_skills` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `operator_id` INTEGER NOT NULL,
    `skill_operation_id` INTEGER NOT NULL,
    `level` TINYINT NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `operator_operation_skills_skill_operation_id_idx`(`skill_operation_id`),
    UNIQUE INDEX `operator_operation_skills_operator_id_skill_operation_id_key`(`operator_id`, `skill_operation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_rating_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `operator_id` INTEGER NOT NULL,
    `machine_type_id` INTEGER NULL,
    `skill_operation_id` INTEGER NULL,
    `old_level` TINYINT NULL,
    `new_level` TINYINT NULL,
    `source` ENUM('GRID', 'IMPORT') NOT NULL DEFAULT 'GRID',
    `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `skill_rating_history_operator_id_changed_at_idx`(`operator_id`, `changed_at`),
    INDEX `skill_rating_history_machine_type_id_idx`(`machine_type_id`),
    INDEX `skill_rating_history_skill_operation_id_idx`(`skill_operation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `skill_operations` ADD CONSTRAINT `skill_operations_grade_id_fkey` FOREIGN KEY (`grade_id`) REFERENCES `operation_grades`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operator_machine_skills` ADD CONSTRAINT `operator_machine_skills_operator_id_fkey` FOREIGN KEY (`operator_id`) REFERENCES `operators`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operator_machine_skills` ADD CONSTRAINT `operator_machine_skills_machine_type_id_fkey` FOREIGN KEY (`machine_type_id`) REFERENCES `machine_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operator_operation_skills` ADD CONSTRAINT `operator_operation_skills_operator_id_fkey` FOREIGN KEY (`operator_id`) REFERENCES `operators`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operator_operation_skills` ADD CONSTRAINT `operator_operation_skills_skill_operation_id_fkey` FOREIGN KEY (`skill_operation_id`) REFERENCES `skill_operations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_rating_history` ADD CONSTRAINT `skill_rating_history_operator_id_fkey` FOREIGN KEY (`operator_id`) REFERENCES `operators`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_rating_history` ADD CONSTRAINT `skill_rating_history_machine_type_id_fkey` FOREIGN KEY (`machine_type_id`) REFERENCES `machine_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_rating_history` ADD CONSTRAINT `skill_rating_history_skill_operation_id_fkey` FOREIGN KEY (`skill_operation_id`) REFERENCES `skill_operations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Seed the three grades of the Excel skill matrix
INSERT INTO `operation_grades` (`code`, `name`, `sort_order`, `updated_at`) VALUES
    ('A', 'A grade operations', 1, CURRENT_TIMESTAMP(3)),
    ('B', 'B grade operations', 2, CURRENT_TIMESTAMP(3)),
    ('C', 'C grade operations', 3, CURRENT_TIMESTAMP(3));

-- Note: the init migration's foreign keys were re-added here while the dev database was MyISAM
-- (which ignores foreign keys). Those duplicates were removed; they fail on InnoDB (MySQL error 1826).
