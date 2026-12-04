
-- AlterTable
ALTER TABLE `operations` ADD COLUMN `category` ENUM('SEWING', 'HELPER', 'QC', 'FINISHING') NOT NULL DEFAULT 'SEWING',
    MODIFY `machine_type_id` INTEGER NULL;

-- CreateTable
CREATE TABLE `import_batches` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` ENUM('OPERATION_BULLETIN', 'SKILL_MATRIX') NOT NULL,
    `status` ENUM('NEEDS_DECISIONS', 'READY', 'COMMITTED', 'DISCARDED') NOT NULL DEFAULT 'NEEDS_DECISIONS',
    `file_name` VARCHAR(255) NOT NULL,
    `file_data` MEDIUMBLOB NOT NULL,
    `summary` JSON NOT NULL,
    `issues` JSON NOT NULL,
    `options` JSON NOT NULL,
    `result` JSON NULL,
    `created_by_id` INTEGER NOT NULL,
    `committed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `import_batches_status_idx`(`status`),
    INDEX `import_batches_created_by_id_idx`(`created_by_id`),
    INDEX `import_batches_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `import_batches` ADD CONSTRAINT `import_batches_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
