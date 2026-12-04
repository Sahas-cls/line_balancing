-- Sign in with email. Existing accounts have none until an administrator sets it (User access screen);
-- until then they can still sign in with their username.
ALTER TABLE `users` ADD COLUMN `email` VARCHAR(254) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `users_email_key` ON `users`(`email`);
