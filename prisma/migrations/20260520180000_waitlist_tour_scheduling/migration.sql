-- Waitlist tour scheduling: location, invite tracking, prospect reminders
ALTER TABLE `WaitlistEntry` ADD COLUMN `tourLocation` VARCHAR(500) NULL;
ALTER TABLE `WaitlistEntry` ADD COLUMN `tourInviteSentAt` DATETIME(3) NULL;
ALTER TABLE `WaitlistEntry` ADD COLUMN `tourReminderSentAt` DATETIME(3) NULL;
