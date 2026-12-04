-- Factory settings become versioned: each save or confirmation adds a version and none is ever changed,
-- so anything that records the version it used keeps the settings it was made with.
-- The existing row of each factory becomes version 1; its change log rows point at it.

-- Drop the foreign keys that are rebuilt below
ALTER TABLE `factory_settings` DROP FOREIGN KEY `factory_settings_eff_confirmed_by_id_fkey`;
ALTER TABLE `factory_settings` DROP FOREIGN KEY `factory_settings_factory_id_fkey`;
ALTER TABLE `factory_settings` DROP FOREIGN KEY `factory_settings_updated_by_id_fkey`;
ALTER TABLE `setting_changes` DROP FOREIGN KEY `setting_changes_factory_id_fkey`;

-- factory_settings: version number, created instead of updated (data kept)
ALTER TABLE `factory_settings`
    ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1,
    CHANGE COLUMN `updated_at` `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CHANGE COLUMN `updated_by_id` `created_by_id` INTEGER NULL;
ALTER TABLE `factory_settings` ALTER COLUMN `version` DROP DEFAULT;

CREATE UNIQUE INDEX `factory_settings_factory_id_version_key` ON `factory_settings`(`factory_id`, `version`);
DROP INDEX `factory_settings_factory_id_key` ON `factory_settings`;
DROP INDEX `factory_settings_updated_by_id_idx` ON `factory_settings`;
CREATE INDEX `factory_settings_created_by_id_idx` ON `factory_settings`(`created_by_id`);

-- setting_changes: which version each change created
ALTER TABLE `setting_changes` ADD COLUMN `settings_id` INTEGER NULL;
UPDATE `setting_changes` c JOIN `factory_settings` s ON s.`factory_id` = c.`factory_id` AND s.`version` = 1 SET c.`settings_id` = s.`id`;
DELETE FROM `setting_changes` WHERE `settings_id` IS NULL;
ALTER TABLE `setting_changes` MODIFY `settings_id` INTEGER NOT NULL;
CREATE INDEX `setting_changes_settings_id_idx` ON `setting_changes`(`settings_id`);

-- Foreign keys: nothing a version points at can be deleted
ALTER TABLE `factory_settings` ADD CONSTRAINT `factory_settings_factory_id_fkey` FOREIGN KEY (`factory_id`) REFERENCES `factories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `factory_settings` ADD CONSTRAINT `factory_settings_eff_confirmed_by_id_fkey` FOREIGN KEY (`eff_confirmed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `factory_settings` ADD CONSTRAINT `factory_settings_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `setting_changes` ADD CONSTRAINT `setting_changes_factory_id_fkey` FOREIGN KEY (`factory_id`) REFERENCES `factories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `setting_changes` ADD CONSTRAINT `setting_changes_settings_id_fkey` FOREIGN KEY (`settings_id`) REFERENCES `factory_settings`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
