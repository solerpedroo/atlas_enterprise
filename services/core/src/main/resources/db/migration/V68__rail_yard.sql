-- Wave 3D-11: Rail Yard & Multimodal Railway Extension (RAIL-01..06, E3D-12, E3D-13, DT-S07).
-- Experimental simulation/laboratory rail module; not certified railway signaling.

CREATE TABLE rail_terminal (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 site_id uuid,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 max_consist_length_m integer NOT NULL DEFAULT 300 CHECK(max_consist_length_m BETWEEN 20 AND 2000),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,site_id) REFERENCES site(tenant_id,id)
);

CREATE TABLE rail_track_node (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 terminal_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 kind text NOT NULL CHECK(kind IN ('ENDPOINT','SWITCH','PLATFORM','SIDING')),
 x_m double precision NOT NULL,
 y_m double precision NOT NULL DEFAULT 0,
 z_m double precision NOT NULL,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,terminal_id,code),
 FOREIGN KEY(tenant_id,terminal_id) REFERENCES rail_terminal(tenant_id,id)
);

CREATE TABLE rail_track_block (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 terminal_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 from_node_id uuid NOT NULL,
 to_node_id uuid NOT NULL,
 length_m double precision NOT NULL CHECK(length_m > 5),
 max_speed_ms double precision NOT NULL DEFAULT 8.0 CHECK(max_speed_ms > 0.5 AND max_speed_ms <= 40),
 direction text NOT NULL DEFAULT 'BOTH' CHECK(direction IN ('BOTH','FORWARD')),
 switch_state text NOT NULL DEFAULT 'MAIN' CHECK(switch_state IN ('MAIN','DIVERGE','LOCKED')),
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),
 geometry_points jsonb NOT NULL DEFAULT '[]'::jsonb,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,terminal_id,code),
 FOREIGN KEY(tenant_id,terminal_id) REFERENCES rail_terminal(tenant_id,id),
 FOREIGN KEY(tenant_id,from_node_id) REFERENCES rail_track_node(tenant_id,id),
 FOREIGN KEY(tenant_id,to_node_id) REFERENCES rail_track_node(tenant_id,id),
 CHECK(from_node_id <> to_node_id)
);

CREATE TABLE rail_train (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 terminal_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 locomotive_length_m double precision NOT NULL DEFAULT 15.5 CHECK(locomotive_length_m BETWEEN 8 AND 40),
 state text NOT NULL DEFAULT 'PARKED'
  CHECK(state IN ('PARKED','SCHEDULED','MOVING','WAITING','BLOCKED')),
 current_block_id uuid,
 position_m double precision NOT NULL DEFAULT 0 CHECK(position_m >= 0),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,terminal_id) REFERENCES rail_terminal(tenant_id,id),
 FOREIGN KEY(tenant_id,current_block_id) REFERENCES rail_track_block(tenant_id,id)
);

CREATE TABLE rail_wagon (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 terminal_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9._-]{1,40}$'),
 kind text NOT NULL DEFAULT 'FLATCAR_40' CHECK(kind IN ('FLATCAR_20','FLATCAR_40')),
 length_m double precision NOT NULL DEFAULT 14.2 CHECK(length_m BETWEEN 6 AND 30),
 tare_kg integer NOT NULL DEFAULT 22000 CHECK(tare_kg > 0),
 max_payload_kg integer NOT NULL DEFAULT 60000 CHECK(max_payload_kg > 0),
 active_train_id uuid,
 consist_position integer CHECK(consist_position IS NULL OR consist_position >= 1),
 container_code text,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,terminal_id) REFERENCES rail_terminal(tenant_id,id),
 FOREIGN KEY(tenant_id,active_train_id) REFERENCES rail_train(tenant_id,id)
);
-- Prevent a container from being loaded onto two wagons simultaneously
CREATE UNIQUE INDEX rail_wagon_unique_container
 ON rail_wagon(tenant_id,container_code)
 WHERE container_code IS NOT NULL;
CREATE UNIQUE INDEX rail_wagon_unique_train_pos
 ON rail_wagon(tenant_id,active_train_id,consist_position)
 WHERE active_train_id IS NOT NULL AND consist_position IS NOT NULL;

CREATE TABLE rail_block_reservation (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 terminal_id uuid NOT NULL,
 block_id uuid NOT NULL,
 train_id uuid NOT NULL,
 starts_at_s integer NOT NULL CHECK(starts_at_s >= 0),
 ends_at_s integer NOT NULL CHECK(ends_at_s > starts_at_s),
 consist_length_m double precision NOT NULL CHECK(consist_length_m > 0),
 state text NOT NULL DEFAULT 'ACTIVE' CHECK(state IN ('ACTIVE','RELEASED','CANCELLED')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,terminal_id) REFERENCES rail_terminal(tenant_id,id),
 FOREIGN KEY(tenant_id,block_id) REFERENCES rail_track_block(tenant_id,id),
 FOREIGN KEY(tenant_id,train_id) REFERENCES rail_train(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES membership
);
CREATE INDEX rail_res_block_window ON rail_block_reservation(tenant_id,block_id,starts_at_s,ends_at_s)
 WHERE state='ACTIVE';

CREATE TABLE rail_transfer (
 tenant_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 terminal_id uuid NOT NULL,
 container_code text NOT NULL CHECK(length(trim(container_code)) BETWEEN 1 AND 64),
 from_mode text NOT NULL CHECK(from_mode IN ('ROAD','YARD','RAIL','PORT')),
 to_mode text NOT NULL CHECK(to_mode IN ('ROAD','YARD','RAIL','PORT')),
 wagon_id uuid,
 tariff_cents bigint NOT NULL DEFAULT 18500 CHECK(tariff_cents >= 0),
 status text NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('PENDING','COMPLETED')),
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200),
 actor uuid NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,terminal_id) REFERENCES rail_terminal(tenant_id,id),
 FOREIGN KEY(tenant_id,wagon_id) REFERENCES rail_wagon(tenant_id,id),
 FOREIGN KEY(tenant_id,actor) REFERENCES membership,
 CHECK(from_mode <> to_mode)
);

GRANT SELECT,INSERT,UPDATE ON rail_terminal,rail_track_node,rail_track_block,rail_train,rail_wagon,rail_block_reservation,rail_transfer TO atlas_app;
