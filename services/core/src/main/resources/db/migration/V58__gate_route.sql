-- A single sealed container is one routing shipment, even if it contains multiple visits.
ALTER TABLE export_appointment ADD UNIQUE(tenant_id,site_id,id);
ALTER TABLE route_run ADD COLUMN appointment_id uuid,
 ADD FOREIGN KEY(tenant_id,site_id,appointment_id) REFERENCES export_appointment(tenant_id,site_id,id);
CREATE INDEX route_appointment ON route_run(tenant_id,appointment_id,created_at DESC,id)
 WHERE appointment_id IS NOT NULL;
CREATE UNIQUE INDEX route_appointment_pending ON route_run(tenant_id,appointment_id)
 WHERE appointment_id IS NOT NULL AND state='QUEUED';
