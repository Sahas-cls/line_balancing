-- CreateTable
CREATE TABLE `user_page_permissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `page` VARCHAR(40) NOT NULL,
    `can_view` BOOLEAN NOT NULL DEFAULT false,
    `can_add` BOOLEAN NOT NULL DEFAULT false,
    `can_edit` BOOLEAN NOT NULL DEFAULT false,
    `can_delete` BOOLEAN NOT NULL DEFAULT false,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `user_page_permissions_user_id_page_key`(`user_id`, `page`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_page_permissions` ADD CONSTRAINT `user_page_permissions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing users keep seeing every page (view only) after access control is switched on.
-- Admins need no rows: they can do everything. Users registered from now on start with no access.
INSERT INTO `user_page_permissions` (`user_id`, `page`, `can_view`, `updated_at`)
SELECT u.`id`, p.`page`, true, CURRENT_TIMESTAMP(3)
FROM `users` u
CROSS JOIN (
    SELECT 'factories' AS `page` UNION ALL SELECT 'lines' UNION ALL SELECT 'operators' UNION ALL SELECT 'styles'
    UNION ALL SELECT 'operations' UNION ALL SELECT 'machine-types' UNION ALL SELECT 'operation-grades'
    UNION ALL SELECT 'skill-operations' UNION ALL SELECT 'skill-matrix' UNION ALL SELECT 'machine-capacity'
    UNION ALL SELECT 'sequence' UNION ALL SELECT 'imports' UNION ALL SELECT 'settings'
) p
WHERE u.`role` = 'USER' AND u.`deleted_at` IS NULL;
