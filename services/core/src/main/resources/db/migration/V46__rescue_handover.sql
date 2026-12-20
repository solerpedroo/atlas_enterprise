-- Keep the original sealed labels and verified geometry. The relief bay contains
-- a centred copy of the original bay at the door. Missing supports fail closed.
CREATE VIEW rescue_manifest AS
 SELECT m.tenant_id,m.review_id,h.id unit_id,c.unit_version,h.gross_g,
 (pose->>'x')::int+(v.width_mm-o.width_mm)/2 x,(pose->>'y')::int y,(pose->>'z')::int z,
 (pose->>'widthMm')::int width_mm,(pose->>'heightMm')::int height_mm,
 (pose->>'depthMm')::int depth_mm,pose->>'rotation' rotation,position_no
 FROM rescue_mission m JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=m.trip_id
 JOIN trip_failure f ON f.tenant_id=t.tenant_id AND f.trip_id=t.id
 JOIN fleet_resource v ON v.tenant_id=m.tenant_id AND v.id=m.vehicle_id
 JOIN fleet_resource o ON o.tenant_id=m.tenant_id AND o.id=t.vehicle_id
 JOIN cargo_run a ON a.tenant_id=t.tenant_id AND a.id=t.cargo_id AND a.load_id=t.load_id AND a.state='SUCCEEDED'
 CROSS JOIN LATERAL jsonb_array_elements(a.result#>'{proposal,placements}') WITH ORDINALITY p(pose,position_no)
 JOIN transport_load_unit u ON u.tenant_id=t.tenant_id AND u.load_id=t.load_id AND u.unit_id=(pose->>'id')::uuid AND u.released
 JOIN dock_check c ON c.tenant_id=u.tenant_id AND c.visit_id=u.visit_id AND c.unit_id=u.unit_id AND c.verified_at IS NOT NULL
 JOIN handling_unit h ON h.tenant_id=c.tenant_id AND h.id=c.unit_id AND h.state='SHIPPED' AND h.version=c.unit_version+1
 WHERE h.id=ANY(f.retained) AND h.temperature=v.temperature AND v.temperature=o.temperature
 AND v.width_mm>=o.width_mm AND v.height_mm>=o.height_mm AND v.depth_mm>=o.depth_mm AND v.payload_g>=o.payload_g
 AND NOT EXISTS(SELECT FROM jsonb_array_elements_text(pose->'supportIds') support WHERE NOT (support::uuid=ANY(f.retained)))
 AND NOT EXISTS(SELECT FROM delivery_unit d WHERE d.tenant_id=h.tenant_id AND d.unit_id=h.id);

CREATE TABLE rescue_handover(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),review_id uuid NOT NULL,actor uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('OFFER','ACCEPT')),labels text[] NOT NULL CHECK(cardinality(labels) BETWEEN 1 AND 200),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,review_id,action),
 FOREIGN KEY(tenant_id,review_id) REFERENCES rescue_review,FOREIGN KEY(tenant_id,actor) REFERENCES membership
);

CREATE FUNCTION guard_rescue_handover() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,operations,pg_temp AS $$
DECLARE m rescue_mission%ROWTYPE; expected text[]; packages uuid[]; units uuid[]; offered rescue_handover%ROWTYPE;
BEGIN
 SELECT f.retained INTO units FROM rescue_mission a JOIN transport_trip t ON t.tenant_id=a.tenant_id AND t.id=a.trip_id
 JOIN trip_failure f ON f.tenant_id=t.tenant_id AND f.trip_id=t.id
 WHERE a.tenant_id=NEW.tenant_id AND a.review_id=NEW.review_id FOR UPDATE OF t;
 SELECT * INTO m FROM rescue_mission WHERE tenant_id=NEW.tenant_id AND review_id=NEW.review_id;
 IF NOT FOUND OR m.arrived_at IS NULL OR NOT EXISTS(SELECT FROM driver_account d JOIN membership u USING(tenant_id,subject)
 WHERE d.tenant_id=m.tenant_id AND d.subject=NEW.actor AND u.enabled AND u.role='DRIVER'
 AND d.driver_id=CASE WHEN NEW.action='OFFER' THEN m.original_driver ELSE m.driver_id END)
 THEN RAISE EXCEPTION 'handover requires arrival and both drivers' USING ERRCODE='23514'; END IF;
 PERFORM FROM fleet_resource WHERE tenant_id=m.tenant_id AND id IN (m.vehicle_id,m.driver_id) ORDER BY id FOR UPDATE;
 NEW.recorded_at:=clock_timestamp();
 SELECT * INTO offered FROM rescue_handover WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND action='OFFER';
 SELECT array_agg(concat('ATLAS-HU-',unit_id,'-V',unit_version) ORDER BY unit_id),array_agg(unit_id ORDER BY unit_id)
 INTO expected,packages FROM rescue_manifest WHERE tenant_id=m.tenant_id AND review_id=m.review_id;
 IF NEW.recorded_at<m.arrived_at OR NEW.recorded_at>=m.ends_at OR packages IS DISTINCT FROM units
 OR NEW.labels IS DISTINCT FROM expected
 OR (NEW.action='OFFER')<>(offered.id IS NULL)
 OR (NEW.action='ACCEPT' AND (offered.actor=NEW.actor OR offered.recorded_at>=NEW.recorded_at OR offered.labels<>NEW.labels))
 OR EXISTS(SELECT FROM open_incident WHERE tenant_id=m.tenant_id AND vehicle_id=m.vehicle_id AND kind='BREAKDOWN')
 OR EXISTS(SELECT FROM rescue_handover WHERE tenant_id=m.tenant_id AND review_id=m.review_id AND action='ACCEPT')
 THEN RAISE EXCEPTION 'handover mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_rescue_handover BEFORE INSERT ON rescue_handover FOR EACH ROW EXECUTE FUNCTION guard_rescue_handover();

CREATE VIEW rescue_custody AS
 SELECT m.tenant_id,m.review_id,m.trip_id,m.original_driver,m.driver_id,m.vehicle_id,
 cardinality(f.retained) packages,a.recorded_at offered_at,b.recorded_at transferred_at,
 CASE WHEN b.id IS NULL THEN m.original_driver ELSE m.driver_id END custodian,
 CASE WHEN b.id IS NULL THEN t.vehicle_id ELSE m.vehicle_id END carrier
 FROM rescue_mission m JOIN transport_trip t ON t.tenant_id=m.tenant_id AND t.id=m.trip_id
 JOIN trip_failure f ON f.tenant_id=t.tenant_id AND f.trip_id=t.id
 LEFT JOIN rescue_handover a ON a.tenant_id=m.tenant_id AND a.review_id=m.review_id AND a.action='OFFER'
 LEFT JOIN rescue_handover b ON b.tenant_id=m.tenant_id AND b.review_id=m.review_id AND b.action='ACCEPT';
GRANT SELECT ON rescue_manifest,rescue_custody TO atlas_app;
GRANT SELECT,INSERT ON rescue_handover TO atlas_app;
