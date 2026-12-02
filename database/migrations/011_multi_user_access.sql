BEGIN;
ALTER TABLE users ADD COLUMN role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','inactive','rejected','withdrawn')),
  ADD COLUMN auth_version integer NOT NULL DEFAULT 0,
  ADD COLUMN must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN reviewed_by uuid REFERENCES users(id),
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN rejection_reason text,
  ADD COLUMN last_login_at timestamptz,
  ADD COLUMN ai_limit integer CHECK (ai_limit BETWEEN 0 AND 100000);
UPDATE users SET role='admin' WHERE id=(SELECT id FROM users ORDER BY created_at,id LIMIT 1);
CREATE INDEX users_status_created_idx ON users(status,created_at DESC);
CREATE TABLE service_menus (
  code text PRIMARY KEY, name text NOT NULL, path text NOT NULL, icon text NOT NULL,
  parent text REFERENCES service_menus(code), position integer NOT NULL,
  enabled boolean NOT NULL DEFAULT true, new_member boolean NOT NULL DEFAULT true, note text NOT NULL DEFAULT ''
);
INSERT INTO service_menus(code,name,path,icon,position) VALUES
 ('assistant','AI 비서','/assistant','assistant',10),('dashboard','대시보드','/dashboard','dashboard',20),
 ('schedule','일정 관리','/schedule','schedule',30),('tasks','할 일 관리','/tasks','tasks',40),
 ('finance','가계부','/finance','finance',50),('inventory','냉장고 관리','/inventory','inventory',60),
 ('utilities','관리비·공과금','/utilities','utilities',70),('knowledge','메모·지식','/knowledge','knowledge',80),
 ('learning','개발·학습','/learning','learning',90),('analytics','생활 분석','/analytics','analytics',100),
 ('life','일상 기록','/life','life',110),('baseball','야구','/baseball','baseball',120);
INSERT INTO service_menus(code,name,path,icon,position,parent) VALUES
 ('fixed','고정 지출 관리','/finance?tab=fixed','finance',51,'finance'),
 ('saving','저축 및 투자','/finance?tab=saving','finance',52,'finance'),
 ('accounts','결제수단 관리','/finance?tab=accounts','finance',53,'finance'),
 ('finance-stats','월별 통계','/finance?tab=finance-stats','finance',54,'finance'),
 ('settlements','정산·대납 관리','/finance?tab=settlements','finance',55,'finance'),
 ('subscriptions','구독 서비스 관리','/finance?tab=subscriptions','finance',56,'finance'),
 ('opening','기초 재무 내역','/finance?tab=opening','finance',57,'finance');
CREATE TABLE menu_permission_groups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL UNIQUE);
CREATE TABLE menu_group_permissions (
  group_id uuid NOT NULL REFERENCES menu_permission_groups(id) ON DELETE CASCADE,
  code text NOT NULL REFERENCES service_menus(code), allowed boolean NOT NULL, PRIMARY KEY(group_id,code)
);
CREATE TABLE user_permission_groups (
  user_id uuid NOT NULL REFERENCES users(id), group_id uuid NOT NULL REFERENCES menu_permission_groups(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,group_id)
);
CREATE INDEX user_permission_groups_group_idx ON user_permission_groups(group_id);
CREATE TABLE user_menu_permissions (
  user_id uuid NOT NULL REFERENCES users(id), code text NOT NULL REFERENCES service_menus(code),
  allowed boolean NOT NULL, PRIMARY KEY(user_id,code)
);
INSERT INTO menu_permission_groups(id,name) VALUES ('00000000-0000-4000-8000-000000000001','전체 기능');
INSERT INTO menu_group_permissions SELECT '00000000-0000-4000-8000-000000000001',code,true FROM service_menus;
INSERT INTO user_permission_groups SELECT id,'00000000-0000-4000-8000-000000000001' FROM users;
CREATE TABLE service_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), name text NOT NULL DEFAULT '온하루',
  signup text NOT NULL DEFAULT 'approval' CHECK(signup IN ('closed','approval','open')),
  default_group uuid REFERENCES menu_permission_groups(id) ON DELETE SET NULL,
  auto_existing boolean NOT NULL DEFAULT false, maintenance boolean NOT NULL DEFAULT false,
  maintenance_message text NOT NULL DEFAULT '서비스 점검 중입니다.',
  ai_enabled boolean NOT NULL DEFAULT true, ai_daily integer NOT NULL DEFAULT 100 CHECK(ai_daily BETWEEN 0 AND 100000),
  ai_global_daily integer NOT NULL DEFAULT 1000 CHECK(ai_global_daily BETWEEN 0 AND 1000000),
  ai_parallel integer NOT NULL DEFAULT 1 CHECK(ai_parallel BETWEEN 1 AND 8)
);
INSERT INTO service_settings DEFAULT VALUES;
CREATE FUNCTION grant_new_service_menu() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.new_member AND (SELECT auto_existing FROM service_settings WHERE singleton) THEN
    INSERT INTO user_menu_permissions(user_id,code,allowed)
    SELECT id,NEW.code,true FROM users WHERE status<>'withdrawn' ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER new_menu_defaults AFTER INSERT ON service_menus FOR EACH ROW EXECUTE FUNCTION grant_new_service_menu();
CREATE TABLE admin_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor uuid REFERENCES users(id), target text,
  action text NOT NULL, detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE login_histories (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid REFERENCES users(id),
  result text NOT NULL CHECK(result IN ('success','credentials','status','limited')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_histories_user_idx ON login_histories(user_id,created_at DESC);
CREATE TABLE auth_rate_windows (
  bucket text PRIMARY KEY, hits integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE service_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), audience uuid REFERENCES users(id),
  kind text NOT NULL CHECK(kind IN ('general','maintenance','update')), title text NOT NULL, body text NOT NULL,
  starts_at timestamptz NOT NULL, ends_at timestamptz, enabled boolean NOT NULL, important boolean NOT NULL,
  CHECK(ends_at IS NULL OR ends_at>=starts_at)
);
CREATE TABLE ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
  outcome text NOT NULL DEFAULT 'running' CHECK(outcome IN ('running','success','failure')),
  started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, duration_ms integer
);
CREATE INDEX ai_usage_user_idx ON ai_usage_logs(user_id,started_at DESC);
CREATE INDEX ai_usage_started_idx ON ai_usage_logs(started_at DESC);
COMMIT;
