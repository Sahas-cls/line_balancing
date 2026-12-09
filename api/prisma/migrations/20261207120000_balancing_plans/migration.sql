-- CreateTable
CREATE TABLE `balancing_plans` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `line_id` INTEGER NOT NULL,
    `style_id` INTEGER NOT NULL,
    `settings_id` INTEGER NOT NULL,
    `parent_plan_id` INTEGER NULL,
    `number` INTEGER NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `source` ENUM('OPTIMISER', 'MANUAL', 'WORKBOOK') NOT NULL,
    `status` ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `objective` VARCHAR(20) NULL,
    `basis` VARCHAR(10) NOT NULL,
    `target_day` INTEGER NOT NULL,
    `present` JSON NOT NULL,
    `rules` JSON NOT NULL,
    `solve` JSON NULL,
    `metrics` JSON NULL,
    `comment` VARCHAR(500) NOT NULL DEFAULT '',
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `balancing_plans_line_id_status_idx`(`line_id`, `status`),
    INDEX `balancing_plans_style_id_idx`(`style_id`),
    INDEX `balancing_plans_settings_id_idx`(`settings_id`),
    INDEX `balancing_plans_parent_plan_id_idx`(`parent_plan_id`),
    INDEX `balancing_plans_created_by_id_idx`(`created_by_id`),
    UNIQUE INDEX `balancing_plans_line_id_number_key`(`line_id`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `balancing_stations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plan_id` INTEGER NOT NULL,
    `pos` SMALLINT NOT NULL,
    `operator_id` INTEGER NULL,

    INDEX `balancing_stations_operator_id_idx`(`operator_id`),
    UNIQUE INDEX `balancing_stations_plan_id_pos_key`(`plan_id`, `pos`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `station_tasks` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `station_id` INTEGER NOT NULL,
    `operation_id` INTEGER NOT NULL,
    `share` DECIMAL(5, 4) NOT NULL,

    INDEX `station_tasks_operation_id_idx`(`operation_id`),
    UNIQUE INDEX `station_tasks_station_id_operation_id_key`(`station_id`, `operation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plan_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plan_id` INTEGER NOT NULL,
    `user_id` INTEGER NULL,
    `action` VARCHAR(30) NOT NULL,
    `comment` VARCHAR(500) NOT NULL DEFAULT '',
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `plan_events_plan_id_at_idx`(`plan_id`, `at`),
    INDEX `plan_events_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `balancing_plans` ADD CONSTRAINT `balancing_plans_line_id_fkey` FOREIGN KEY (`line_id`) REFERENCES `lines`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `balancing_plans` ADD CONSTRAINT `balancing_plans_style_id_fkey` FOREIGN KEY (`style_id`) REFERENCES `styles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `balancing_plans` ADD CONSTRAINT `balancing_plans_settings_id_fkey` FOREIGN KEY (`settings_id`) REFERENCES `factory_settings`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `balancing_plans` ADD CONSTRAINT `balancing_plans_parent_plan_id_fkey` FOREIGN KEY (`parent_plan_id`) REFERENCES `balancing_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `balancing_plans` ADD CONSTRAINT `balancing_plans_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `balancing_stations` ADD CONSTRAINT `balancing_stations_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `balancing_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `balancing_stations` ADD CONSTRAINT `balancing_stations_operator_id_fkey` FOREIGN KEY (`operator_id`) REFERENCES `operators`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `station_tasks` ADD CONSTRAINT `station_tasks_station_id_fkey` FOREIGN KEY (`station_id`) REFERENCES `balancing_stations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `station_tasks` ADD CONSTRAINT `station_tasks_operation_id_fkey` FOREIGN KEY (`operation_id`) REFERENCES `operations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `plan_events` ADD CONSTRAINT `plan_events_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `balancing_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `plan_events` ADD CONSTRAINT `plan_events_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
