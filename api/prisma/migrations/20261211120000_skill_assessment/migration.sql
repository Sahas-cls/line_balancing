-- CreateTable
CREATE TABLE `operator_style_operation_skills` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `operator_id` INTEGER NOT NULL,
    `operation_id` INTEGER NOT NULL,
    `level` TINYINT NOT NULL,
    `performance` DECIMAL(6, 2) NOT NULL,
    `assessed_at` DATETIME(3) NOT NULL,
    `assessment_id` INTEGER NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `operator_style_operation_skills_assessment_id_key`(`assessment_id`),
    INDEX `operator_style_operation_skills_operation_id_idx`(`operation_id`),
    UNIQUE INDEX `operator_style_operation_skills_operator_id_operation_id_key`(`operator_id`, `operation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_assessments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(20) NOT NULL,
    `client_id` VARCHAR(40) NOT NULL,
    `operator_id` INTEGER NOT NULL,
    `operation_id` INTEGER NOT NULL,
    `style_id` INTEGER NOT NULL,
    `line_id` INTEGER NULL,
    `type` ENUM('INITIAL', 'REASSESSMENT', 'TRAINEE') NOT NULL DEFAULT 'REASSESSMENT',
    `status` ENUM('DRAFT', 'PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'DRAFT',
    `smv` DECIMAL(8, 4) NOT NULL,
    `reading_count` SMALLINT NOT NULL,
    `avg_seconds` DECIMAL(8, 2) NULL,
    `min_seconds` DECIMAL(8, 2) NULL,
    `max_seconds` DECIMAL(8, 2) NULL,
    `performance` DECIMAL(6, 2) NULL,
    `proposed_level` TINYINT NOT NULL,
    `previous_level` TINYINT NULL,
    `settings_id` INTEGER NOT NULL,
    `remarks` VARCHAR(500) NULL,
    `assessed_by_id` INTEGER NOT NULL,
    `assessed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `submitted_at` DATETIME(3) NULL,
    `reviewed_by_id` INTEGER NULL,
    `reviewed_at` DATETIME(3) NULL,
    `reject_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `skill_assessments_code_key`(`code`),
    UNIQUE INDEX `skill_assessments_client_id_key`(`client_id`),
    INDEX `skill_assessments_operator_id_operation_id_idx`(`operator_id`, `operation_id`),
    INDEX `skill_assessments_status_idx`(`status`),
    INDEX `skill_assessments_assessed_by_id_idx`(`assessed_by_id`),
    INDEX `skill_assessments_assessed_at_idx`(`assessed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_assessment_readings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assessment_id` INTEGER NOT NULL,
    `seq` SMALLINT NOT NULL,
    `seconds` DECIMAL(8, 2) NOT NULL,
    `excluded` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `skill_assessment_readings_assessment_id_seq_key`(`assessment_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_assessment_comments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assessment_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `text` VARCHAR(1000) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `skill_assessment_comments_assessment_id_idx`(`assessment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `operator_style_operation_skills` ADD CONSTRAINT `operator_style_operation_skills_operator_id_fkey` FOREIGN KEY (`operator_id`) REFERENCES `operators`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operator_style_operation_skills` ADD CONSTRAINT `operator_style_operation_skills_operation_id_fkey` FOREIGN KEY (`operation_id`) REFERENCES `operations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operator_style_operation_skills` ADD CONSTRAINT `operator_style_operation_skills_assessment_id_fkey` FOREIGN KEY (`assessment_id`) REFERENCES `skill_assessments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_operator_id_fkey` FOREIGN KEY (`operator_id`) REFERENCES `operators`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_operation_id_fkey` FOREIGN KEY (`operation_id`) REFERENCES `operations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_style_id_fkey` FOREIGN KEY (`style_id`) REFERENCES `styles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_line_id_fkey` FOREIGN KEY (`line_id`) REFERENCES `lines`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_settings_id_fkey` FOREIGN KEY (`settings_id`) REFERENCES `factory_settings`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_assessed_by_id_fkey` FOREIGN KEY (`assessed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessments` ADD CONSTRAINT `skill_assessments_reviewed_by_id_fkey` FOREIGN KEY (`reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessment_readings` ADD CONSTRAINT `skill_assessment_readings_assessment_id_fkey` FOREIGN KEY (`assessment_id`) REFERENCES `skill_assessments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessment_comments` ADD CONSTRAINT `skill_assessment_comments_assessment_id_fkey` FOREIGN KEY (`assessment_id`) REFERENCES `skill_assessments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `skill_assessment_comments` ADD CONSTRAINT `skill_assessment_comments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

