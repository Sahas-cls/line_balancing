-- CreateTable
CREATE TABLE `factory_settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `factory_id` INTEGER NOT NULL,
    `hours_per_day` DECIMAL(4, 2) NOT NULL DEFAULT 9,
    `break_minutes` SMALLINT NOT NULL DEFAULT 0,
    `plan_efficiency` SMALLINT NOT NULL DEFAULT 80,
    `ramp_up` JSON NOT NULL,
    `eff_level_1` SMALLINT NOT NULL DEFAULT 30,
    `eff_level_2` SMALLINT NOT NULL DEFAULT 50,
    `eff_level_3` SMALLINT NOT NULL DEFAULT 70,
    `eff_level_4` SMALLINT NOT NULL DEFAULT 85,
    `eff_confirmed_at` DATETIME(3) NULL,
    `eff_confirmed_by_id` INTEGER NULL,
    `min_skill_level` SMALLINT NOT NULL DEFAULT 2,
    `max_ops_per_operator` SMALLINT NOT NULL DEFAULT 4,
    `max_machine_types_per_operator` SMALLINT NOT NULL DEFAULT 2,
    `max_operators_per_operation` SMALLINT NOT NULL DEFAULT 3,
    `min_share_minutes` SMALLINT NOT NULL DEFAULT 6,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by_id` INTEGER NULL,

    UNIQUE INDEX `factory_settings_factory_id_key`(`factory_id`),
    INDEX `factory_settings_eff_confirmed_by_id_idx`(`eff_confirmed_by_id`),
    INDEX `factory_settings_updated_by_id_idx`(`updated_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `setting_changes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `factory_id` INTEGER NOT NULL,
    `field` VARCHAR(60) NOT NULL,
    `old_value` VARCHAR(255) NULL,
    `new_value` VARCHAR(255) NULL,
    `changed_by_id` INTEGER NOT NULL,
    `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `setting_changes_factory_id_changed_at_idx`(`factory_id`, `changed_at`),
    INDEX `setting_changes_changed_by_id_idx`(`changed_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `factory_settings` ADD CONSTRAINT `factory_settings_factory_id_fkey` FOREIGN KEY (`factory_id`) REFERENCES `factories`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `factory_settings` ADD CONSTRAINT `factory_settings_eff_confirmed_by_id_fkey` FOREIGN KEY (`eff_confirmed_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `factory_settings` ADD CONSTRAINT `factory_settings_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `setting_changes` ADD CONSTRAINT `setting_changes_factory_id_fkey` FOREIGN KEY (`factory_id`) REFERENCES `factories`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE `setting_changes` ADD CONSTRAINT `setting_changes_changed_by_id_fkey` FOREIGN KEY (`changed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
