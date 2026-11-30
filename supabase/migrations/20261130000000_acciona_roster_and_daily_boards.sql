-- ==============================================================================
-- MIGRACION: ROL ACCIONA, TABLEROS DIARIOS (RECOGIDAS / ZARPES) Y ENVIOS EMAIL
-- FECHA: 2026-11-30
-- ==============================================================================

-- 1. ENRIQUECER CLIENTES CORPORATIVOS (Destinatarios correo + Switch autogestion B2B)
ALTER TABLE public.clientes_corporativos
    ADD COLUMN IF NOT EXISTS emails_notificacion TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS permite_carga_rol_b2b BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS config_programacion JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.clientes_corporativos.emails_notificacion IS 'Lista de correos corporativos destinatarios de los tableros de Recogidas y Zarpes.';
COMMENT ON COLUMN public.clientes_corporativos.permite_carga_rol_b2b IS 'Cuando es true, permite que el usuario CLIENTE_B2B importe directamente el rol Excel de turnos.';
COMMENT ON COLUMN public.clientes_corporativos.config_programacion IS 'Preferencias de presentacion de tableros/correos (titulo, destino, nota legal).';

-- 2. ENRIQUECER PASAJEROS (Sector/Comuna, Area operativa y flags de transporte)
ALTER TABLE public.pasajeros
    ADD COLUMN IF NOT EXISTS comuna TEXT,
    ADD COLUMN IF NOT EXISTS area TEXT,
    ADD COLUMN IF NOT EXISTS requiere_transporte BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS fuera_radio BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_pasajeros_cliente_nombre
    ON public.pasajeros (cliente_corporativo_id, lower(nombre_completo));

-- 3. ENRIQUECER TURNOS_PASAJEROS (Hora salida nullable "Por confirmar", cruce medianoche, idempotencia)
ALTER TABLE public.turnos_pasajeros
    ALTER COLUMN hora_salida DROP NOT NULL,
    ALTER COLUMN direccion_recogida DROP NOT NULL,
    ALTER COLUMN sede_id DROP NOT NULL;

ALTER TABLE public.turnos_pasajeros
    ALTER COLUMN direccion_recogida SET DEFAULT '';

ALTER TABLE public.turnos_pasajeros
    ADD COLUMN IF NOT EXISTS salida_dia_siguiente BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS area TEXT,
    ADD COLUMN IF NOT EXISTS codigo_turno_raw TEXT,
    ADD COLUMN IF NOT EXISTS origen_carga TEXT NOT NULL DEFAULT 'manual';

-- Deduplicar de forma segura cualquier registro historico repetido antes del indice unico
DELETE FROM public.turnos_pasajeros tp
USING (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY cliente_corporativo_id, pasajero_id, fecha
               ORDER BY updated_at DESC, created_at DESC, id DESC
           ) AS rn
    FROM public.turnos_pasajeros
) dup
WHERE tp.id = dup.id
  AND dup.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_turnos_pasajeros_unique_dia
    ON public.turnos_pasajeros (cliente_corporativo_id, pasajero_id, fecha);

-- 4. ENRIQUECER VIAJES (Bloques de Ingreso/Zarpe, Movil y publicacion al cliente)
ALTER TABLE public.viajes
    ADD COLUMN IF NOT EXISTS fecha_servicio DATE,
    ADD COLUMN IF NOT EXISTS hora_ingreso TIME,
    ADD COLUMN IF NOT EXISTS hora_llegada_estimada TIME,
    ADD COLUMN IF NOT EXISTS hora_zarpe TIME,
    ADD COLUMN IF NOT EXISTS etiqueta_movil TEXT,
    ADD COLUMN IF NOT EXISTS orden_movil INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS nota_programacion TEXT,
    ADD COLUMN IF NOT EXISTS publicado_cliente BOOLEAN NOT NULL DEFAULT false;

UPDATE public.viajes
SET fecha_servicio = (fecha_programada AT TIME ZONE 'America/Santiago')::DATE
WHERE fecha_servicio IS NULL
  AND fecha_programada IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_viajes_cliente_fecha_tipo
    ON public.viajes (cliente_corporativo_id, fecha_servicio, tipo_viaje);

-- 5. ENRIQUECER VIAJE_PASAJEROS (Horas planificadas individuales y comuna para Zarpes)
ALTER TABLE public.viaje_pasajeros
    ADD COLUMN IF NOT EXISTS hora_recogida_programada TIME,
    ADD COLUMN IF NOT EXISTS hora_salida_programada TIME,
    ADD COLUMN IF NOT EXISTS salida_dia_siguiente BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS comuna_parada TEXT;

-- 6. TABLA DE AUDITORIA DE ENVIOS DE PROGRAMACION (RESEND)
CREATE TABLE IF NOT EXISTS public.envios_programacion (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_corporativo_id UUID NOT NULL REFERENCES public.clientes_corporativos(id) ON DELETE RESTRICT,
    fecha DATE NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('recogidas', 'zarpes')),
    asunto TEXT NOT NULL,
    destinatarios TEXT[] NOT NULL DEFAULT '{}',
    estado TEXT NOT NULL DEFAULT 'enviado' CHECK (estado IN ('enviado', 'error')),
    resend_message_id TEXT,
    error_detalle TEXT,
    enviado_por_perfil_id UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_envios_programacion_cliente_fecha
    ON public.envios_programacion (cliente_corporativo_id, fecha DESC, tipo);

ALTER TABLE public.envios_programacion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "envios_admin_ops_dispatcher_all" ON public.envios_programacion;
CREATE POLICY "envios_admin_ops_dispatcher_all" ON public.envios_programacion
    FOR ALL TO authenticated
    USING (get_auth_rol() IN ('ADMIN', 'OPERACIONES', 'DISPATCHER'))
    WITH CHECK (get_auth_rol() IN ('ADMIN', 'OPERACIONES', 'DISPATCHER'));

DROP POLICY IF EXISTS "envios_b2b_select" ON public.envios_programacion;
CREATE POLICY "envios_b2b_select" ON public.envios_programacion
    FOR SELECT TO authenticated
    USING (get_auth_rol() = 'CLIENTE_B2B' AND cliente_corporativo_id = get_b2b_cliente_id());

REVOKE ALL ON TABLE public.envios_programacion FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.envios_programacion TO authenticated;
GRANT ALL ON TABLE public.envios_programacion TO service_role;

-- 7. RPC TRANSACCIONAL: import_acciona_roster (Upsert idempotente de rol matriz Acciona)
CREATE OR REPLACE FUNCTION public.import_acciona_roster(
    p_cliente_id UUID,
    p_registros JSONB,
    p_fecha_desde DATE DEFAULT NULL,
    p_fecha_hasta DATE DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_rol TEXT;
    v_cliente_id UUID;
    v_permite_b2b BOOLEAN := false;
    v_sede_id UUID;
    v_reg JSONB;
    v_turno JSONB;
    v_pasajero_id UUID;
    v_rut_raw TEXT;
    v_rut_clean TEXT;
    v_rut_base TEXT;
    v_nombre TEXT;
    v_area TEXT;
    v_fuera_radio BOOLEAN;
    v_direccion TEXT;
    v_comuna TEXT;
    v_telefono TEXT;
    v_fecha DATE;
    v_estado_dia TEXT;
    v_hora_entrada TIME;
    v_hora_salida TIME;
    v_salida_dia_sig BOOLEAN;
    v_codigo_raw TEXT;
    v_existing_turno RECORD;
    v_pax_creados INT := 0;
    v_pax_actualizados INT := 0;
    v_turnos_creados INT := 0;
    v_turnos_actualizados INT := 0;
    v_turnos_cancelados INT := 0;
    v_turnos_sin_cambios INT := 0;
    v_pax_sin_direccion INT := 0;
BEGIN
    v_rol := get_auth_rol();

    IF v_rol IN ('ADMIN', 'OPERACIONES') THEN
        v_cliente_id := p_cliente_id;
        IF v_cliente_id IS NULL THEN
            RAISE EXCEPTION 'Debe especificar un cliente corporativo válido.';
        END IF;
    ELSIF v_rol = 'CLIENTE_B2B' THEN
        v_cliente_id := get_b2b_cliente_id();
        IF v_cliente_id IS NULL THEN
            RAISE EXCEPTION 'Usuario B2B sin cliente corporativo asociado.';
        END IF;
        SELECT permite_carga_rol_b2b INTO v_permite_b2b
        FROM public.clientes_corporativos
        WHERE id = v_cliente_id;
        IF NOT COALESCE(v_permite_b2b, false) THEN
            RAISE EXCEPTION 'La carga directa de rol no está habilitada para su cuenta. Contacte a Neira Transportes.';
        END IF;
    ELSE
        RAISE EXCEPTION 'Acceso denegado. No tiene permisos para importar roles de turnos.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.clientes_corporativos WHERE id = v_cliente_id) THEN
        RAISE EXCEPTION 'El cliente corporativo especificado no existe.';
    END IF;

    IF p_registros IS NULL OR jsonb_typeof(p_registros) != 'array' THEN
        RAISE EXCEPTION 'El parámetro p_registros debe ser un arreglo JSON.';
    END IF;

    -- Resolver o crear sede por defecto del cliente (ej. Aeropuerto)
    SELECT id INTO v_sede_id
    FROM public.sedes
    WHERE cliente_corporativo_id = v_cliente_id AND estado = 'activo'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_sede_id IS NULL THEN
        INSERT INTO public.sedes (cliente_corporativo_id, nombre, direccion, estado)
        VALUES (v_cliente_id, 'Aeropuerto', 'Aeropuerto Carriel Sur, Talcahuano', 'activo')
        RETURNING id INTO v_sede_id;
    END IF;

    FOR v_reg IN SELECT * FROM jsonb_array_elements(p_registros)
    LOOP
        v_nombre := trim(COALESCE(v_reg->>'nombre_completo', ''));
        IF v_nombre = '' THEN
            CONTINUE;
        END IF;

        v_rut_raw := trim(COALESCE(v_reg->>'rut', ''));
        v_rut_clean := upper(regexp_replace(v_rut_raw, '[^0-9kK-]', '', 'g'));
        v_rut_base := split_part(v_rut_clean, '-', 1);
        v_area := NULLIF(trim(COALESCE(v_reg->>'area', '')), '');
        v_fuera_radio := COALESCE((v_reg->>'fuera_radio')::BOOLEAN, false);
        v_direccion := NULLIF(trim(COALESCE(v_reg->>'direccion', '')), '');
        v_comuna := NULLIF(trim(COALESCE(v_reg->>'comuna', '')), '');
        v_telefono := NULLIF(trim(COALESCE(v_reg->>'telefono', '')), '');

        v_pasajero_id := NULL;

        -- 1. Match por RUT exacto
        IF v_rut_clean != '' THEN
            SELECT id INTO v_pasajero_id
            FROM public.pasajeros
            WHERE cliente_corporativo_id = v_cliente_id
              AND upper(regexp_replace(rut, '[^0-9kK-]', '', 'g')) = v_rut_clean
            LIMIT 1;
        END IF;

        -- 2. Match por RUT base sin DV (caso comun en Excel Acciona: "10938548" vs "10938548-K")
        IF v_pasajero_id IS NULL AND length(v_rut_base) >= 7 THEN
            SELECT id INTO v_pasajero_id
            FROM public.pasajeros
            WHERE cliente_corporativo_id = v_cliente_id
              AND split_part(upper(regexp_replace(rut, '[^0-9kK-]', '', 'g')), '-', 1) = v_rut_base
            LIMIT 1;
        END IF;

        -- 3. Match fallback por nombre completo normalizado
        IF v_pasajero_id IS NULL THEN
            SELECT id INTO v_pasajero_id
            FROM public.pasajeros
            WHERE cliente_corporativo_id = v_cliente_id
              AND lower(trim(nombre_completo)) = lower(v_nombre)
            LIMIT 1;
        END IF;

        IF v_pasajero_id IS NOT NULL THEN
            UPDATE public.pasajeros
            SET
                area = COALESCE(v_area, area),
                fuera_radio = CASE WHEN v_fuera_radio THEN true ELSE fuera_radio END,
                direccion_defecto = COALESCE(v_direccion, direccion_defecto),
                comuna = COALESCE(v_comuna, comuna),
                telefono = COALESCE(v_telefono, telefono),
                updated_at = now()
            WHERE id = v_pasajero_id;
            v_pax_actualizados := v_pax_actualizados + 1;
        ELSE
            INSERT INTO public.pasajeros (
                cliente_corporativo_id,
                sede_id,
                nombre_completo,
                rut,
                telefono,
                direccion_defecto,
                comuna,
                area,
                requiere_transporte,
                fuera_radio,
                estado
            ) VALUES (
                v_cliente_id,
                v_sede_id,
                v_nombre,
                CASE
                    WHEN v_rut_clean != '' THEN v_rut_clean
                    ELSE 'SIN-RUT-' || substr(md5(lower(v_nombre)), 1, 8)
                END,
                v_telefono,
                v_direccion,
                v_comuna,
                v_area,
                NOT v_fuera_radio,
                v_fuera_radio,
                'activo'
            ) RETURNING id INTO v_pasajero_id;
            v_pax_creados := v_pax_creados + 1;
        END IF;

        -- Procesar turnos diarios del colaborador
        IF v_reg->'turnos' IS NOT NULL AND jsonb_typeof(v_reg->'turnos') = 'array' THEN
            FOR v_turno IN SELECT * FROM jsonb_array_elements(v_reg->'turnos')
            LOOP
                v_fecha := (v_turno->>'fecha')::DATE;
                IF p_fecha_desde IS NOT NULL AND v_fecha < p_fecha_desde THEN CONTINUE; END IF;
                IF p_fecha_hasta IS NOT NULL AND v_fecha > p_fecha_hasta THEN CONTINUE; END IF;

                v_estado_dia := COALESCE(v_turno->>'estado_dia', 'libre');
                v_codigo_raw := NULLIF(trim(COALESCE(v_turno->>'codigo_raw', '')), '');

                SELECT * INTO v_existing_turno
                FROM public.turnos_pasajeros
                WHERE cliente_corporativo_id = v_cliente_id
                  AND pasajero_id = v_pasajero_id
                  AND fecha = v_fecha
                FOR UPDATE;

                IF v_estado_dia = 'turno' THEN
                    v_hora_entrada := (v_turno->>'hora_entrada')::TIME;
                    v_hora_salida := CASE
                        WHEN NULLIF(trim(COALESCE(v_turno->>'hora_salida', '')), '') IS NULL THEN NULL
                        ELSE (v_turno->>'hora_salida')::TIME
                    END;
                    v_salida_dia_sig := COALESCE((v_turno->>'salida_dia_siguiente')::BOOLEAN, false);

                    IF FOUND THEN
                        IF v_existing_turno.estado != 'cancelado'
                           AND v_existing_turno.hora_entrada = v_hora_entrada
                           AND v_existing_turno.hora_salida IS NOT DISTINCT FROM v_hora_salida
                           AND v_existing_turno.salida_dia_siguiente = v_salida_dia_sig THEN
                            v_turnos_sin_cambios := v_turnos_sin_cambios + 1;
                        ELSE
                            UPDATE public.turnos_pasajeros
                            SET
                                hora_entrada = v_hora_entrada,
                                hora_salida = v_hora_salida,
                                salida_dia_siguiente = v_salida_dia_sig,
                                area = COALESCE(v_area, area),
                                codigo_turno_raw = v_codigo_raw,
                                origen_carga = 'acciona_excel',
                                estado = CASE WHEN estado = 'completado' THEN 'completado' ELSE 'programado' END,
                                estado_ida = CASE WHEN estado_ida = 'completado' THEN 'completado' ELSE 'programado' END,
                                estado_regreso = CASE WHEN estado_regreso = 'completado' THEN 'completado' ELSE 'programado' END,
                                updated_at = now()
                            WHERE id = v_existing_turno.id;
                            v_turnos_actualizados := v_turnos_actualizados + 1;
                        END IF;
                    ELSE
                        INSERT INTO public.turnos_pasajeros (
                            cliente_corporativo_id,
                            pasajero_id,
                            sede_id,
                            fecha,
                            hora_entrada,
                            hora_salida,
                            salida_dia_siguiente,
                            direccion_recogida,
                            area,
                            codigo_turno_raw,
                            origen_carga,
                            estado,
                            estado_ida,
                            estado_regreso
                        ) VALUES (
                            v_cliente_id,
                            v_pasajero_id,
                            v_sede_id,
                            v_fecha,
                            v_hora_entrada,
                            v_hora_salida,
                            v_salida_dia_sig,
                            COALESCE(v_direccion, (SELECT COALESCE(direccion_defecto, '') FROM public.pasajeros WHERE id = v_pasajero_id)),
                            v_area,
                            v_codigo_raw,
                            'acciona_excel',
                            'programado',
                            'programado',
                            'programado'
                        );
                        v_turnos_creados := v_turnos_creados + 1;
                    END IF;
                ELSE
                    -- Dia libre / licencia / vacaciones: si existia un turno pendiente, cancelarlo
                    IF FOUND AND v_existing_turno.estado NOT IN ('cancelado', 'completado') THEN
                        UPDATE public.turnos_pasajeros
                        SET
                            estado = 'cancelado',
                            estado_ida = CASE WHEN estado_ida = 'completado' THEN 'completado' ELSE 'cancelado' END,
                            estado_regreso = CASE WHEN estado_regreso = 'completado' THEN 'completado' ELSE 'cancelado' END,
                            codigo_turno_raw = COALESCE(v_codigo_raw, codigo_turno_raw),
                            updated_at = now()
                        WHERE id = v_existing_turno.id;
                        v_turnos_cancelados := v_turnos_cancelados + 1;
                    END IF;
                END IF;
            END LOOP;
        END IF;
    END LOOP;

    SELECT count(*) INTO v_pax_sin_direccion
    FROM public.pasajeros
    WHERE cliente_corporativo_id = v_cliente_id
      AND estado = 'activo'
      AND requiere_transporte = true
      AND (direccion_defecto IS NULL OR trim(direccion_defecto) = '');

    RETURN jsonb_build_object(
        'success', true,
        'cliente_id', v_cliente_id,
        'pasajeros_creados', v_pax_creados,
        'pasajeros_actualizados', v_pax_actualizados,
        'pasajeros_sin_direccion', v_pax_sin_direccion,
        'turnos_creados', v_turnos_creados,
        'turnos_actualizados', v_turnos_actualizados,
        'turnos_cancelados', v_turnos_cancelados,
        'turnos_sin_cambios', v_turnos_sin_cambios
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.import_acciona_roster(UUID, JSONB, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_acciona_roster(UUID, JSONB, DATE, DATE) TO authenticated;

-- 8. RPC TRANSACCIONAL: save_daily_dispatch_plan (Guarda/publica tablero diario Recogidas o Zarpes)
CREATE OR REPLACE FUNCTION public.save_daily_dispatch_plan(
    p_cliente_id UUID,
    p_fecha DATE,
    p_tipo TEXT,
    p_bloques JSONB,
    p_nota_programacion TEXT DEFAULT NULL,
    p_publicar BOOLEAN DEFAULT false
)
RETURNS JSONB AS $$
DECLARE
    v_rol TEXT;
    v_tipo_viaje TEXT;
    v_sede_id UUID;
    v_sede_nombre TEXT;
    v_bloque JSONB;
    v_movil JSONB;
    v_pax JSONB;
    v_viaje_id UUID;
    v_existing_estado TEXT;
    v_kept_ids UUID[] := '{}';
    v_hora_bloque TIME;
    v_hora_llegada TIME;
    v_hora_zarpe TIME;
    v_conductor_id UUID;
    v_vehiculo_id UUID;
    v_pasajero_id UUID;
    v_turno_id UUID;
    v_fecha_prog TIMESTAMPTZ;
    v_etiqueta TEXT;
    v_orden_movil INT;
    v_orden_pax INT;
    v_viajes_guardados INT := 0;
    v_obs_origen TEXT;
    v_obs_destino TEXT;
BEGIN
    v_rol := get_auth_rol();
    IF v_rol NOT IN ('ADMIN', 'OPERACIONES', 'DISPATCHER') THEN
        RAISE EXCEPTION 'Acceso denegado. Solo personal interno puede guardar la programación diaria.';
    END IF;

    IF p_tipo = 'recogidas' THEN
        v_tipo_viaje := 'ida';
    ELSIF p_tipo = 'zarpes' THEN
        v_tipo_viaje := 'regreso';
    ELSE
        RAISE EXCEPTION 'Tipo de tablero inválido: %. Debe ser recogidas o zarpes.', p_tipo;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.clientes_corporativos WHERE id = p_cliente_id) THEN
        RAISE EXCEPTION 'Cliente corporativo no encontrado.';
    END IF;

    IF p_bloques IS NULL OR jsonb_typeof(p_bloques) != 'array' THEN
        RAISE EXCEPTION 'El parámetro p_bloques debe ser un arreglo JSON.';
    END IF;

    SELECT id, nombre INTO v_sede_id, v_sede_nombre
    FROM public.sedes
    WHERE cliente_corporativo_id = p_cliente_id AND estado = 'activo'
    ORDER BY created_at ASC
    LIMIT 1;

    v_sede_nombre := COALESCE(v_sede_nombre, 'Aeropuerto');

    FOR v_bloque IN SELECT * FROM jsonb_array_elements(p_bloques)
    LOOP
        v_hora_bloque := (v_bloque->>'hora_bloque')::TIME;
        v_orden_movil := 0;

        IF v_bloque->'moviles' IS NULL OR jsonb_typeof(v_bloque->'moviles') != 'array' THEN
            CONTINUE;
        END IF;

        FOR v_movil IN SELECT * FROM jsonb_array_elements(v_bloque->'moviles')
        LOOP
            IF v_movil->'pasajeros' IS NULL OR jsonb_array_length(v_movil->'pasajeros') = 0 THEN
                CONTINUE;
            END IF;

            v_orden_movil := v_orden_movil + 1;
            v_etiqueta := COALESCE(NULLIF(trim(v_movil->>'etiqueta_movil'), ''), 'Móvil ' || lpad(v_orden_movil::TEXT, 2, '0'));
            v_hora_llegada := CASE
                WHEN NULLIF(trim(COALESCE(v_movil->>'hora_llegada_estimada', '')), '') IS NULL THEN NULL
                ELSE (v_movil->>'hora_llegada_estimada')::TIME
            END;
            v_hora_zarpe := CASE
                WHEN NULLIF(trim(COALESCE(v_movil->>'hora_zarpe', '')), '') IS NULL THEN v_hora_bloque
                ELSE (v_movil->>'hora_zarpe')::TIME
            END;

            v_conductor_id := CASE
                WHEN NULLIF(trim(COALESCE(v_movil->>'conductor_id', '')), '') IS NULL THEN NULL
                ELSE (v_movil->>'conductor_id')::UUID
            END;
            v_vehiculo_id := CASE
                WHEN NULLIF(trim(COALESCE(v_movil->>'vehiculo_id', '')), '') IS NULL THEN NULL
                ELSE (v_movil->>'vehiculo_id')::UUID
            END;

            -- Si viene conductor y vehiculo, validar que existan y esten activos
            IF v_conductor_id IS NOT NULL THEN
                IF NOT EXISTS (SELECT 1 FROM public.conductores WHERE id = v_conductor_id AND estado = 'activo') THEN
                    RAISE EXCEPTION 'El conductor asignado a % no está activo o no existe.', v_etiqueta;
                END IF;
            END IF;
            IF v_vehiculo_id IS NOT NULL THEN
                IF NOT EXISTS (SELECT 1 FROM public.vehiculos WHERE id = v_vehiculo_id AND estado = 'operativo') THEN
                    RAISE EXCEPTION 'El vehículo asignado a % no está operativo o no existe.', v_etiqueta;
                END IF;
            END IF;

            v_fecha_prog := ((p_fecha::TEXT || ' ' || COALESCE(
                CASE WHEN v_tipo_viaje = 'ida' THEN COALESCE(v_hora_llegada, v_hora_bloque) ELSE v_hora_zarpe END,
                v_hora_bloque
            )::TEXT)::TIMESTAMP AT TIME ZONE 'America/Santiago');

            v_obs_origen := CASE WHEN v_tipo_viaje = 'ida' THEN 'Domicilios (Ruta ' || v_etiqueta || ')' ELSE v_sede_nombre END;
            v_obs_destino := CASE WHEN v_tipo_viaje = 'ida' THEN v_sede_nombre ELSE 'Domicilios (Ruta ' || v_etiqueta || ')' END;

            v_viaje_id := CASE
                WHEN NULLIF(trim(COALESCE(v_movil->>'viaje_id', '')), '') IS NULL THEN NULL
                ELSE (v_movil->>'viaje_id')::UUID
            END;

            v_existing_estado := NULL;
            IF v_viaje_id IS NOT NULL THEN
                SELECT estado INTO v_existing_estado
                FROM public.viajes
                WHERE id = v_viaje_id
                  AND cliente_corporativo_id = p_cliente_id
                  AND fecha_servicio = p_fecha
                  AND tipo_viaje = v_tipo_viaje
                FOR UPDATE;

                IF NOT FOUND THEN
                    v_viaje_id := NULL;
                END IF;
            END IF;

            IF v_viaje_id IS NULL THEN
                INSERT INTO public.viajes (
                    cliente_corporativo_id,
                    sede_id,
                    fecha_servicio,
                    fecha_programada,
                    tipo_viaje,
                    estado,
                    origen_direccion,
                    destino_direccion,
                    hora_ingreso,
                    hora_llegada_estimada,
                    hora_zarpe,
                    etiqueta_movil,
                    orden_movil,
                    nota_programacion,
                    publicado_cliente
                ) VALUES (
                    p_cliente_id,
                    v_sede_id,
                    p_fecha,
                    v_fecha_prog,
                    v_tipo_viaje,
                    CASE WHEN v_conductor_id IS NOT NULL AND v_vehiculo_id IS NOT NULL THEN 'asignado' ELSE 'validado' END,
                    v_obs_origen,
                    v_obs_destino,
                    CASE WHEN v_tipo_viaje = 'ida' THEN v_hora_bloque ELSE NULL END,
                    CASE WHEN v_tipo_viaje = 'ida' THEN v_hora_llegada ELSE NULL END,
                    CASE WHEN v_tipo_viaje = 'regreso' THEN v_hora_zarpe ELSE NULL END,
                    v_etiqueta,
                    v_orden_movil,
                    p_nota_programacion,
                    p_publicar
                ) RETURNING id INTO v_viaje_id;
            ELSE
                UPDATE public.viajes
                SET
                    fecha_programada = v_fecha_prog,
                    hora_ingreso = CASE WHEN v_tipo_viaje = 'ida' THEN v_hora_bloque ELSE hora_ingreso END,
                    hora_llegada_estimada = CASE WHEN v_tipo_viaje = 'ida' THEN v_hora_llegada ELSE hora_llegada_estimada END,
                    hora_zarpe = CASE WHEN v_tipo_viaje = 'regreso' THEN v_hora_zarpe ELSE hora_zarpe END,
                    etiqueta_movil = v_etiqueta,
                    orden_movil = v_orden_movil,
                    nota_programacion = p_nota_programacion,
                    publicado_cliente = p_publicar,
                    estado = CASE
                        WHEN v_existing_estado IN ('solicitado', 'validado', 'asignado') THEN
                            CASE WHEN v_conductor_id IS NOT NULL AND v_vehiculo_id IS NOT NULL THEN 'asignado' ELSE 'validado' END
                        ELSE v_existing_estado
                    END,
                    updated_at = now()
                WHERE id = v_viaje_id;
            END IF;

            v_kept_ids := array_append(v_kept_ids, v_viaje_id);

            -- Sincronizar asignacion activa si corresponde
            IF v_conductor_id IS NOT NULL AND v_vehiculo_id IS NOT NULL THEN
                UPDATE public.asignaciones
                SET estado = 'reemplazada', updated_at = now()
                WHERE viaje_id = v_viaje_id
                  AND estado = 'activa'
                  AND (conductor_id != v_conductor_id OR vehiculo_id != v_vehiculo_id);

                IF NOT EXISTS (
                    SELECT 1 FROM public.asignaciones
                    WHERE viaje_id = v_viaje_id
                      AND estado = 'activa'
                      AND conductor_id = v_conductor_id
                      AND vehiculo_id = v_vehiculo_id
                ) THEN
                    INSERT INTO public.asignaciones (viaje_id, conductor_id, vehiculo_id, estado)
                    VALUES (v_viaje_id, v_conductor_id, v_vehiculo_id, 'activa');
                END IF;
            END IF;

            -- Reconstruir manifiesto del movil (preservando abordajes si el viaje ya inicio)
            IF COALESCE(v_existing_estado, 'validado') IN ('solicitado', 'validado', 'asignado') THEN
                DELETE FROM public.viaje_pasajeros WHERE viaje_id = v_viaje_id;
            END IF;

            v_orden_pax := 0;
            FOR v_pax IN SELECT * FROM jsonb_array_elements(v_movil->'pasajeros')
            LOOP
                v_orden_pax := v_orden_pax + 1;
                v_pasajero_id := (v_pax->>'pasajero_id')::UUID;

                IF NOT EXISTS (
                    SELECT 1 FROM public.pasajeros
                    WHERE id = v_pasajero_id AND cliente_corporativo_id = p_cliente_id
                ) THEN
                    RAISE EXCEPTION 'El pasajero % no pertenece al cliente corporativo indicado.', v_pasajero_id;
                END IF;

                v_turno_id := CASE
                    WHEN NULLIF(trim(COALESCE(v_pax->>'turno_id', '')), '') IS NULL THEN NULL
                    ELSE (v_pax->>'turno_id')::UUID
                END;

                INSERT INTO public.viaje_pasajeros (
                    viaje_id,
                    pasajero_id,
                    turno_id,
                    estado,
                    orden_parada,
                    direccion_parada,
                    comuna_parada,
                    hora_recogida_programada,
                    hora_salida_programada,
                    salida_dia_siguiente
                ) VALUES (
                    v_viaje_id,
                    v_pasajero_id,
                    v_turno_id,
                    'pendiente',
                    COALESCE((v_pax->>'orden')::INTEGER, v_orden_pax),
                    COALESCE(NULLIF(trim(v_pax->>'direccion'), ''), (SELECT direccion_defecto FROM public.pasajeros WHERE id = v_pasajero_id)),
                    COALESCE(NULLIF(trim(v_pax->>'comuna'), ''), (SELECT comuna FROM public.pasajeros WHERE id = v_pasajero_id)),
                    CASE
                        WHEN NULLIF(trim(COALESCE(v_pax->>'hora_recogida', '')), '') IS NULL THEN NULL
                        ELSE (v_pax->>'hora_recogida')::TIME
                    END,
                    CASE
                        WHEN NULLIF(trim(COALESCE(v_pax->>'hora_salida', '')), '') IS NULL THEN NULL
                        ELSE (v_pax->>'hora_salida')::TIME
                    END,
                    COALESCE((v_pax->>'salida_dia_siguiente')::BOOLEAN, false)
                )
                ON CONFLICT (viaje_id, pasajero_id) DO UPDATE SET
                    orden_parada = EXCLUDED.orden_parada,
                    turno_id = COALESCE(EXCLUDED.turno_id, viaje_pasajeros.turno_id),
                    direccion_parada = COALESCE(EXCLUDED.direccion_parada, viaje_pasajeros.direccion_parada),
                    comuna_parada = COALESCE(EXCLUDED.comuna_parada, viaje_pasajeros.comuna_parada),
                    hora_recogida_programada = EXCLUDED.hora_recogida_programada,
                    hora_salida_programada = EXCLUDED.hora_salida_programada,
                    salida_dia_siguiente = EXCLUDED.salida_dia_siguiente,
                    updated_at = now();

                -- Vincular turno si existe
                IF v_turno_id IS NOT NULL THEN
                    IF v_tipo_viaje = 'ida' THEN
                        UPDATE public.turnos_pasajeros
                        SET viaje_ida_id = v_viaje_id,
                            estado_ida = CASE WHEN estado_ida = 'completado' THEN 'completado' ELSE 'asignado' END,
                            estado = CASE WHEN estado = 'completado' THEN 'completado' ELSE 'asignado' END,
                            updated_at = now()
                        WHERE id = v_turno_id AND cliente_corporativo_id = p_cliente_id;
                    ELSE
                        UPDATE public.turnos_pasajeros
                        SET viaje_regreso_id = v_viaje_id,
                            estado_regreso = CASE WHEN estado_regreso = 'completado' THEN 'completado' ELSE 'asignado' END,
                            estado = CASE WHEN estado = 'completado' THEN 'completado' ELSE 'asignado' END,
                            updated_at = now()
                        WHERE id = v_turno_id AND cliente_corporativo_id = p_cliente_id;
                    END IF;
                END IF;
            END LOOP;

            v_viajes_guardados := v_viajes_guardados + 1;
        END LOOP;
    END LOOP;

    -- Cancelar viajes borradores/no iniciados del mismo dia y tipo que fueron removidos del tablero
    UPDATE public.viajes
    SET estado = 'cancelado',
        publicado_cliente = false,
        updated_at = now()
    WHERE cliente_corporativo_id = p_cliente_id
      AND fecha_servicio = p_fecha
      AND tipo_viaje = v_tipo_viaje
      AND estado IN ('solicitado', 'validado', 'asignado')
      AND NOT (id = ANY(v_kept_ids));

    RETURN jsonb_build_object(
        'success', true,
        'viajes_guardados', v_viajes_guardados,
        'publicado', p_publicar
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.save_daily_dispatch_plan(UUID, DATE, TEXT, JSONB, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_daily_dispatch_plan(UUID, DATE, TEXT, JSONB, TEXT, BOOLEAN) TO authenticated;

-- 9. RPC DE CONSULTA: get_daily_schedule_board (Lectura segura para Admin, B2B y Edge Function Resend)
CREATE OR REPLACE FUNCTION public.get_daily_schedule_board(
    p_cliente_id UUID,
    p_fecha DATE,
    p_tipo TEXT DEFAULT 'recogidas'
)
RETURNS JSONB AS $$
DECLARE
    v_rol TEXT;
    v_cliente_id UUID;
    v_only_published BOOLEAN := false;
    v_include_address BOOLEAN := true;
    v_tipo_viaje TEXT;
    v_cliente RECORD;
    v_sede_nombre TEXT;
    v_viajes JSONB;
    v_nota TEXT;
    v_publicado BOOLEAN := false;
BEGIN
    -- Permitir invocacion desde Edge Function (service_role) o usuarios autenticados
    IF auth.role() = 'service_role' THEN
        v_cliente_id := p_cliente_id;
        v_only_published := false;
        v_include_address := false; -- En correo masivo nunca exponemos direccion exacta
    ELSE
        v_rol := get_auth_rol();
        IF v_rol IN ('ADMIN', 'OPERACIONES', 'DISPATCHER') THEN
            v_cliente_id := p_cliente_id;
            v_only_published := false;
            v_include_address := true;
        ELSIF v_rol = 'CLIENTE_B2B' THEN
            v_cliente_id := get_b2b_cliente_id();
            v_only_published := true;
            v_include_address := false;
        ELSE
            RAISE EXCEPTION 'Acceso denegado para consultar programación diaria.';
        END IF;
    END IF;

    IF p_tipo = 'recogidas' THEN
        v_tipo_viaje := 'ida';
    ELSIF p_tipo = 'zarpes' THEN
        v_tipo_viaje := 'regreso';
    ELSE
        RAISE EXCEPTION 'Tipo de tablero inválido: %', p_tipo;
    END IF;

    SELECT id, nombre_corporativo, emails_notificacion, config_programacion
    INTO v_cliente
    FROM public.clientes_corporativos
    WHERE id = v_cliente_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cliente corporativo no encontrado.';
    END IF;

    SELECT nombre INTO v_sede_nombre
    FROM public.sedes
    WHERE cliente_corporativo_id = v_cliente_id AND estado = 'activo'
    ORDER BY created_at ASC
    LIMIT 1;

    SELECT v.nota_programacion, bool_or(v.publicado_cliente)
    INTO v_nota, v_publicado
    FROM public.viajes v
    WHERE v.cliente_corporativo_id = v_cliente_id
      AND v.fecha_servicio = p_fecha
      AND v.tipo_viaje = v_tipo_viaje
      AND v.estado != 'cancelado'
      AND (NOT v_only_published OR v.publicado_cliente = true)
    GROUP BY v.nota_programacion
    LIMIT 1;

    SELECT COALESCE(jsonb_agg(row_obj ORDER BY hora_bloque_ord, orden_movil_ord, etiqueta_ord), '[]'::jsonb)
    INTO v_viajes
    FROM (
        SELECT
            COALESCE(
                CASE WHEN v_tipo_viaje = 'ida' THEN v.hora_ingreso ELSE v.hora_zarpe END,
                (v.fecha_programada AT TIME ZONE 'America/Santiago')::TIME
            ) AS hora_bloque_ord,
            COALESCE(v.orden_movil, 1) AS orden_movil_ord,
            COALESCE(v.etiqueta_movil, '') AS etiqueta_ord,
            jsonb_build_object(
                'viaje_id', v.id,
                'estado', v.estado,
                'publicado_cliente', v.publicado_cliente,
                'etiqueta_movil', COALESCE(v.etiqueta_movil, 'Móvil 01'),
                'orden_movil', COALESCE(v.orden_movil, 1),
                'hora_ingreso', to_char(v.hora_ingreso, 'HH24:MI'),
                'hora_llegada_estimada', to_char(v.hora_llegada_estimada, 'HH24:MI'),
                'hora_zarpe', to_char(v.hora_zarpe, 'HH24:MI'),
                'conductor_id', a.conductor_id,
                'conductor_nombre', c.nombre_completo,
                'vehiculo_id', a.vehiculo_id,
                'vehiculo_patente', vh.patente,
                'pasajeros', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'viaje_pasajero_id', vp.id,
                            'pasajero_id', vp.pasajero_id,
                            'turno_id', vp.turno_id,
                            'orden', COALESCE(vp.orden_parada, 1),
                            'nombre', p.nombre_completo,
                            'area', p.area,
                            'comuna', COALESCE(vp.comuna_parada, p.comuna, ''),
                            'direccion', CASE WHEN v_include_address THEN COALESCE(vp.direccion_parada, p.direccion_defecto, '') ELSE NULL END,
                            'hora_recogida', to_char(vp.hora_recogida_programada, 'HH24:MI'),
                            'hora_salida', to_char(vp.hora_salida_programada, 'HH24:MI'),
                            'salida_dia_siguiente', COALESCE(vp.salida_dia_siguiente, false),
                            'estado_abordaje', vp.estado
                        )
                        ORDER BY COALESCE(vp.orden_parada, 999), p.nombre_completo
                    )
                    FROM public.viaje_pasajeros vp
                    JOIN public.pasajeros p ON p.id = vp.pasajero_id
                    WHERE vp.viaje_id = v.id
                ), '[]'::jsonb)
            ) AS row_obj
        FROM public.viajes v
        LEFT JOIN public.asignaciones a ON a.viaje_id = v.id AND a.estado = 'activa'
        LEFT JOIN public.conductores c ON c.id = a.conductor_id
        LEFT JOIN public.vehiculos vh ON vh.id = a.vehiculo_id
        WHERE v.cliente_corporativo_id = v_cliente_id
          AND v.fecha_servicio = p_fecha
          AND v.tipo_viaje = v_tipo_viaje
          AND v.estado != 'cancelado'
          AND (NOT v_only_published OR v.publicado_cliente = true)
    ) sub;

    RETURN jsonb_build_object(
        'cliente_id', v_cliente.id,
        'cliente_nombre', v_cliente.nombre_corporativo,
        'emails_notificacion', COALESCE(v_cliente.emails_notificacion, '{}'),
        'config_programacion', COALESCE(v_cliente.config_programacion, '{}'::jsonb),
        'sede_nombre', COALESCE(v_sede_nombre, 'Aeropuerto'),
        'fecha', p_fecha,
        'tipo', p_tipo,
        'nota_programacion', v_nota,
        'publicado_cliente', COALESCE(v_publicado, false),
        'viajes', v_viajes
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_daily_schedule_board(UUID, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_daily_schedule_board(UUID, DATE, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
