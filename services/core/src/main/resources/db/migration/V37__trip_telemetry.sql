-- Sample only the travelled legs anchored by actual departure events.
CREATE VIEW telemetry_leg AS
 SELECT t.tenant_id,t.id trip_id,p.seq+1 leg,p.site_code origin,coalesce(n.site_code,s.code) destination,
 extract(epoch from (coalesce(n.arrival_at,t.ends_at)-p.ends_at))::int seconds,
 extract(epoch from (p.ends_at-t.starts_at))::int sequence_base,x.occurred_at departed_at,
 (SELECT min(r.occurred_at) FROM driver_report r WHERE r.tenant_id=t.tenant_id AND r.trip_id=t.id AND r.kind='BREAKDOWN') blocked_at
 FROM transport_trip t JOIN site s ON t.tenant_id=s.tenant_id AND t.site_id=s.id
 JOIN trip_stop p ON t.tenant_id=p.tenant_id AND t.id=p.trip_id
 LEFT JOIN trip_stop n ON t.tenant_id=n.tenant_id AND t.id=n.trip_id AND n.seq=p.seq+1
 JOIN trip_execution x ON t.tenant_id=x.tenant_id AND t.id=x.trip_id
 AND ((p.kind='PICKUP' AND x.action='DEPART') OR (p.kind='DROPOFF' AND x.seq=p.seq AND x.action='DELIVER'))
 JOIN domain_outbox q ON t.tenant_id=q.tenant_id AND t.id=q.aggregate_id AND x.trip_version=q.aggregate_version
 AND q.event_type IN ('TripDeparted','DeliveryCompleted')
 WHERE t.state IN ('IN_TRANSIT','COMPLETED') AND p.state='DELIVERED' AND coalesce(n.arrival_at,t.ends_at)>p.ends_at;

CREATE TABLE telemetry_point(
 tenant_id uuid,id uuid DEFAULT gen_random_uuid(),trip_id uuid NOT NULL,leg int NOT NULL CHECK(leg BETWEEN 2 AND 129),
 elapsed_s int NOT NULL CHECK(elapsed_s BETWEEN 0 AND 86400),sequence_no int NOT NULL CHECK(sequence_no BETWEEN 0 AND 86400),
 sampled_at timestamptz NOT NULL,received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 source text NOT NULL DEFAULT 'SIMULATED_GRAPH' CHECK(source='SIMULATED_GRAPH'),
 quality text NOT NULL DEFAULT 'ESTIMATED' CHECK(quality='ESTIMATED'),
 delayed boolean GENERATED ALWAYS AS (received_at-sampled_at>interval '30 seconds') STORED,
 out_of_order boolean NOT NULL,
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,trip_id,sequence_no),
 FOREIGN KEY(tenant_id,trip_id) REFERENCES transport_trip,CHECK(sampled_at<=received_at)
);
GRANT SELECT ON telemetry_leg TO atlas_app;
GRANT SELECT,INSERT ON telemetry_point TO atlas_app;
