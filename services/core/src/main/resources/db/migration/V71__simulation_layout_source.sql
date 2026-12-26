-- Keep the engine's strict SimSnapshot independent from the immutable scene definition.
CREATE TABLE simulation_layout_source (
 tenant_id uuid NOT NULL,
 scenario_id uuid NOT NULL,
 layout_id uuid NOT NULL,
 revision bigint NOT NULL CHECK (revision > 0),
 layout_snapshot jsonb NOT NULL CHECK (jsonb_typeof(layout_snapshot)='object'
   AND layout_snapshot ?& ARRAY['checksum','layoutVersion','assetManifestVersion','entities','revision']
   AND (layout_snapshot->>'revision')::bigint=revision),
 PRIMARY KEY(tenant_id,scenario_id),
 FOREIGN KEY(tenant_id,scenario_id) REFERENCES sim_scenario,
 FOREIGN KEY(tenant_id,layout_id) REFERENCES twin_scene_layout
);
CREATE INDEX simulation_layout_versions ON simulation_layout_source(tenant_id,layout_id,revision);
GRANT SELECT,INSERT ON simulation_layout_source TO atlas_app;

-- A pre-V71 envelope has layoutId in place of a valid engine snapshot.
-- Keep the historical row, but never enqueue it or expose it as a standalone scenario.
CREATE FUNCTION simulation_visible(org uuid, scenario uuid, subject_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,operations,pg_temp AS $$
 SELECT EXISTS (
   SELECT FROM sim_scenario s
   LEFT JOIN simulation_layout_source src ON (src.tenant_id,src.scenario_id)=(s.tenant_id,s.id)
   LEFT JOIN twin_scene_layout l ON (l.tenant_id,l.id)=(src.tenant_id,src.layout_id)
   WHERE s.tenant_id=org AND s.id=scenario AND NOT (s.snapshot ? 'layoutId')
     AND (src.scenario_id IS NULL OR
          (l.site_id IS NULL AND l.created_by=subject_id) OR
          EXISTS(SELECT FROM site_grant g
                 WHERE (g.tenant_id,g.site_id,g.subject)=(org,l.site_id,subject_id)))
 )
$$;
REVOKE ALL ON FUNCTION simulation_visible(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION simulation_visible(uuid,uuid,uuid) TO atlas_app;
