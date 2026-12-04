-- CreateTable
CREATE TABLE `line_machines` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `line_id` INTEGER NOT NULL,
    `machine_type_id` INTEGER NOT NULL,
    `count` SMALLINT NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `line_machines_machine_type_id_idx`(`machine_type_id`),
    UNIQUE INDEX `line_machines_line_id_machine_type_id_key`(`line_id`, `machine_type_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `line_machines` ADD CONSTRAINT `line_machines_line_id_fkey` FOREIGN KEY (`line_id`) REFERENCES `lines`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `line_machines` ADD CONSTRAINT `line_machines_machine_type_id_fkey` FOREIGN KEY (`machine_type_id`) REFERENCES `machine_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
