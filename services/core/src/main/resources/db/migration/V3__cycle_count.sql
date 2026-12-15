ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check CHECK(role IN ('ADMIN','AUDITOR','WAREHOUSE'));
CREATE TABLE count_session (
 tenant_id uuid, id uuid, stock_id uuid NOT NULL, opened_by uuid NOT NULL,
 expected bigint NOT NULL CHECK(expected>=0), stock_version bigint NOT NULL,
 counted bigint CHECK(counted>=0), reason varchar(200), opened_at timestamptz NOT NULL DEFAULT now(),
 approved_by uuid, closed_at timestamptz,
 state text NOT NULL DEFAULT 'OPEN' CHECK(state IN ('OPEN','COUNTED','RECONCILED','STALE')),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,stock_id) REFERENCES stock,
 FOREIGN KEY(tenant_id,opened_by) REFERENCES membership,
 FOREIGN KEY(tenant_id,approved_by) REFERENCES membership,
 CHECK(approved_by IS NULL OR approved_by<>opened_by),
 CHECK((state='RECONCILED')=(approved_by IS NOT NULL)),
 CHECK((state IN ('RECONCILED','STALE'))=(closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX count_open ON count_session(tenant_id,stock_id) WHERE state IN ('OPEN','COUNTED');
GRANT SELECT,INSERT,UPDATE(counted,reason,approved_by,closed_at,state) ON count_session TO atlas_app;
