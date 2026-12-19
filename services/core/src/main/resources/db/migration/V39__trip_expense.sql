-- Actual documents never reuse projected cost or simulated positions.
CREATE TABLE trip_expense(
 tenant_id uuid, id uuid DEFAULT gen_random_uuid(), trip_id uuid NOT NULL,actor uuid NOT NULL,
 category text NOT NULL CHECK(category IN ('FREIGHT','FUEL','TOLL','PARKING','OTHER')),
 document varchar(60) NOT NULL CHECK(document ~ '^EXP-[A-Z0-9-]{4,56}$'),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 1000000000),
 currency text NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
 reason varchar(200) NOT NULL CHECK(length(trim(reason))>0),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,document),
 FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip,
 FOREIGN KEY(tenant_id,actor) REFERENCES membership
);
CREATE INDEX trip_expenses ON trip_expense(tenant_id,trip_id,recorded_at DESC,id);
CREATE INDEX trip_events_by_time ON trip_execution(tenant_id,action,occurred_at,trip_id);
CREATE INDEX transport_promises ON sales_order(tenant_id,site_id,promised_on) WHERE mode='DOMESTIC' AND confirmed_at IS NOT NULL;
GRANT SELECT,INSERT ON trip_expense TO atlas_app;

-- Count distances only for completed journeys. A return leg travels empty.
CREATE VIEW completed_journey AS
 SELECT t.tenant_id,t.site_id,t.id,t.vehicle_id,t.load_id,x.occurred_at completed_at,
 v.payload_g,v.width_mm::bigint*v.height_mm*v.depth_mm capacity_mm3,
 u.gross_g,u.volume_mm3,d.deliveries,d.late,b.meters,b.empty_meters,b.missing,
 e.documents,e.amount_cents
 FROM transport_trip t JOIN trip_execution x ON x.tenant_id=t.tenant_id AND x.trip_id=t.id
 AND x.trip_version=t.version AND x.action='COMPLETE'
 JOIN fleet_resource v ON t.tenant_id=v.tenant_id AND t.vehicle_id=v.id
 JOIN route_run r ON t.tenant_id=r.tenant_id AND t.run_id=r.id
 CROSS JOIN LATERAL (
   SELECT sum(h.gross_g)::bigint gross_g,sum(h.width_mm::bigint*h.depth_mm*h.height_mm)::bigint volume_mm3
   FROM transport_load_unit l JOIN handling_unit h ON l.tenant_id=h.tenant_id AND l.unit_id=h.id
   WHERE l.tenant_id=t.tenant_id AND l.load_id=t.load_id
 ) u
 CROSS JOIN LATERAL (
   SELECT count(*) deliveries,count(*) FILTER(WHERE a.occurred_at>s.ends_at) late
   FROM trip_stop s JOIN trip_execution a ON a.tenant_id=s.tenant_id AND a.trip_id=s.trip_id AND a.seq=s.seq AND a.action='DELIVER'
   JOIN domain_outbox q ON a.tenant_id=q.tenant_id AND a.trip_id=q.aggregate_id AND a.trip_version=q.aggregate_version
   AND q.event_type='DeliveryCompleted'
   WHERE s.tenant_id=t.tenant_id AND s.trip_id=t.id AND s.kind='DROPOFF'
 ) d
 CROSS JOIN LATERAL (
   SELECT coalesce(sum((p->>'meters')::bigint),0)::bigint meters,
    coalesce(sum((p->>'meters')::bigint) FILTER(WHERE s.seq IS NULL),0)::bigint empty_meters,
    count(*) FILTER(WHERE p->>'meters' IS NULL) missing
   FROM telemetry_leg l LEFT JOIN trip_stop s ON l.tenant_id=s.tenant_id AND l.trip_id=s.trip_id AND l.leg=s.seq
   LEFT JOIN LATERAL jsonb_array_elements(r.result->'geometry') p
   ON p->>'source'=l.origin AND p->>'target'=l.destination AND (p->>'seconds')::int=l.seconds
   WHERE l.tenant_id=t.tenant_id AND l.trip_id=t.id
 ) b
 CROSS JOIN LATERAL (
   SELECT count(*) documents,coalesce(sum(a.amount_cents),0)::bigint amount_cents
   FROM trip_expense a WHERE a.tenant_id=t.tenant_id AND a.trip_id=t.id
 ) e
 WHERE t.state='COMPLETED';
GRANT SELECT ON completed_journey TO atlas_app;
