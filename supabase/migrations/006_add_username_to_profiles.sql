-- 006_add_username_to_profiles.sql
-- Allows victims (and staff) to have a unique anonymous login username
-- set after email OTP verification without exposing their email.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;
