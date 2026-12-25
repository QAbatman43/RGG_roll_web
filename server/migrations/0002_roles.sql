-- Rename the season participant role without losing existing assignments or history.
-- Safe to apply again after the Production D1 console update on 2026-12-24.

INSERT INTO roles (code, label) VALUES
    ('viewer', 'залогиненный зритель ргг'),
    ('player', 'участник текущего сезона ргг'),
    ('admin', 'разработчик ргг'),
    ('super_admin', 'главный хост')
ON CONFLICT(code) DO UPDATE SET label = excluded.label;

UPDATE users SET role_code = 'player' WHERE role_code = 'participant';
UPDATE role_changes SET old_role_code = 'player' WHERE old_role_code = 'participant';
UPDATE role_changes SET new_role_code = 'player' WHERE new_role_code = 'participant';
DELETE FROM roles WHERE code = 'participant';
