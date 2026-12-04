-- users and import_batches were created as MyISAM on servers whose default engine is MyISAM.
-- Foreign keys and transactions need InnoDB (a no-op where they already are InnoDB).
ALTER TABLE `users` ENGINE = InnoDB;
ALTER TABLE `import_batches` ENGINE = InnoDB;

-- AlterTable
ALTER TABLE `operations` ADD COLUMN `unplaced` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `styles` ADD COLUMN `sequence_confirmed_at` DATETIME(3) NULL,
    ADD COLUMN `sequence_confirmed_by_id` INTEGER NULL;

-- AddForeignKey
ALTER TABLE `styles` ADD CONSTRAINT `styles_sequence_confirmed_by_id_fkey` FOREIGN KEY (`sequence_confirmed_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
