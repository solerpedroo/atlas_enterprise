ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE','SCHEDULER'));
ALTER TABLE membership ADD COLUMN enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 ADD COLUMN display_name varchar(100);
GRANT UPDATE(role,enabled,version) ON membership TO atlas_app;
GRANT DELETE ON site_grant TO atlas_app;

CREATE FUNCTION add_scheduler() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,operations,pg_temp AS $$
BEGIN
 INSERT INTO operations.membership(tenant_id,subject,role,display_name)
 VALUES(NEW.id,'00000000-0000-4000-8000-000000000001','SCHEDULER','Agendador do estoque');
 RETURN NEW;
END $$;
CREATE TRIGGER provision_scheduler AFTER INSERT ON organization FOR EACH ROW EXECUTE FUNCTION add_scheduler();
INSERT INTO membership(tenant_id,subject,role,display_name)
 SELECT id,'00000000-0000-4000-8000-000000000001','SCHEDULER','Agendador do estoque' FROM organization;
