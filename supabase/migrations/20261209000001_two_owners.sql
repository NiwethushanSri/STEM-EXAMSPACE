-- Owner decision, 9 December 2026: the institution has two owners, so the single-owner index goes.
--
-- What does not change:
-- - Owners are still made only outside the website: by the setup script (first owner) or by SQL run as the database's
--   own roles. invite-user lets an owner invite admins, teachers, tutors and correctors only, and the profile guard
--   (guard_protected_columns) refuses any role change by a signed-in user.
-- - No one, not even another owner, can change, suspend or delete an owner from the website: every account function
--   refuses an owner as its target, and the accounts screen offers no actions on an owner's row.

drop index if exists public.one_owner;
