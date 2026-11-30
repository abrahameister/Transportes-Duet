-- ==============================================================================
-- MIGRACION: AEROPUERTO DE CONCEPCION POR DEFECTO Y DESPACHO MASIVO DIARIO
-- FECHA: 2026-11-30
-- ==============================================================================

-- 1. ACTUALIZAR save_daily_dispatch_plan PARA PRIORIZAR SEDE AEROPUERTO DE CONCEPCION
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

    -- Priorizar sede Aeropuerto si existe; si no, crear/usar Aeropuerto de Concepcion (Carriel Sur)
    SELECT id, nombre INTO v_sede_id, v_sede_nombre
    FROM public.sedes
    WHERE cliente_corporativo_id = p_cliente_id
      AND estado = 'activo'
      AND nombre ILIKE '%aeropuerto%'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_sede_id IS NULL THEN
        INSERT INTO public.sedes (cliente_corporativo_id, nombre, direccion, latitud, longitud, estado)
        VALUES (
            p_cliente_id,
            'Aeropuerto de Concepción',
            'Aeropuerto Carriel Sur, Concepción',
            -36.7726,
            -73.0631,
            'activo'
        )
        RETURNING id, nombre INTO v_sede_id, v_sede_nombre;
    END IF;

    v_sede_nombre := COALESCE(v_sede_nombre, 'Aeropuerto de Concepción');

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

            v_obs_origen := CASE WHEN v_tipo_viaje = 'ida' THEN 'Domicilios (Ruta ' || v_etiqueta || ')' ELSE 'Aeropuerto Carriel Sur, Concepción' END;
            v_obs_destino := CASE WHEN v_tipo_viaje = 'ida' THEN 'Aeropuerto Carriel Sur, Concepción' ELSE 'Domicilios (Ruta ' || v_etiqueta || ')' END;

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
                    destino_lat,
                    destino_lng,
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
                    CASE WHEN v_tipo_viaje = 'ida' THEN -36.7726 ELSE NULL END,
                    CASE WHEN v_tipo_viaje = 'ida' THEN -73.0631 ELSE NULL END,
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
                    sede_id = v_sede_id,
                    fecha_programada = v_fecha_prog,
                    origen_direccion = v_obs_origen,
                    destino_direccion = v_obs_destino,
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

-- 2. ACTUALIZAR get_daily_schedule_board PARA DEVOLVER AEROPUERTO DE CONCEPCION POR DEFECTO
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
    IF auth.role() = 'service_role' THEN
        v_cliente_id := p_cliente_id;
        v_only_published := false;
        v_include_address := false;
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

    SELECT id, nombre_corporativo, contacto_email, emails_notificacion, config_programacion
    INTO v_cliente
    FROM public.clientes_corporativos
    WHERE id = v_cliente_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cliente corporativo no encontrado.';
    END IF;

    SELECT nombre INTO v_sede_nombre
    FROM public.sedes
    WHERE cliente_corporativo_id = v_cliente_id
      AND estado = 'activo'
      AND nombre ILIKE '%aeropuerto%'
    ORDER BY created_at ASC
    LIMIT 1;

    v_sede_nombre := COALESCE(v_sede_nombre, 'Aeropuerto de Concepción');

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
        'contacto_email', v_cliente.contacto_email,
        'emails_notificacion', COALESCE(v_cliente.emails_notificacion, '{}'),
        'config_programacion', COALESCE(v_cliente.config_programacion, '{}'::jsonb),
        'sede_nombre', v_sede_nombre,
        'fecha', p_fecha,
        'tipo', p_tipo,
        'nota_programacion', v_nota,
        'publicado_cliente', COALESCE(v_publicado, false),
        'viajes', v_viajes
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 3. RPC TRANSACCIONAL: dispatch_daily_board (Despachar todos los moviles asignados del dia en 1 clic)
CREATE OR REPLACE FUNCTION public.dispatch_daily_board(
    p_cliente_id UUID,
    p_fecha DATE,
    p_tipo TEXT DEFAULT 'recogidas'
)
RETURNS JSONB AS $$
DECLARE
    v_rol TEXT;
    v_tipo_viaje TEXT;
    v_rec RECORD;
    v_despachados INT := 0;
    v_ya_despachados INT := 0;
    v_sin_asignar INT := 0;
BEGIN
    v_rol := get_auth_rol();
    IF v_rol NOT IN ('ADMIN', 'OPERACIONES', 'DISPATCHER') THEN
        RAISE EXCEPTION 'Acceso denegado. Solo personal interno puede despachar móviles.';
    END IF;

    IF p_tipo = 'recogidas' THEN
        v_tipo_viaje := 'ida';
    ELSIF p_tipo = 'zarpes' THEN
        v_tipo_viaje := 'regreso';
    ELSE
        RAISE EXCEPTION 'Tipo inválido: %', p_tipo;
    END IF;

    FOR v_rec IN
        SELECT v.id, v.estado,
               EXISTS (
                   SELECT 1 FROM public.asignaciones a
                   WHERE a.viaje_id = v.id AND a.estado = 'activa'
               ) AS tiene_asignacion
        FROM public.viajes v
        WHERE v.cliente_corporativo_id = p_cliente_id
          AND v.fecha_servicio = p_fecha
          AND v.tipo_viaje = v_tipo_viaje
          AND v.estado != 'cancelado'
        FOR UPDATE
    LOOP
        IF v_rec.estado IN ('despachado', 'en_camino', 'en_punto', 'abordando', 'en_ruta', 'finalizado') THEN
            v_ya_despachados := v_ya_despachados + 1;
        ELSIF v_rec.tiene_asignacion THEN
            UPDATE public.viajes
            SET estado = 'despachado', updated_at = now()
            WHERE id = v_rec.id;

            PERFORM public.log_trip_event(
                v_rec.id,
                v_rec.estado,
                'despachado',
                'Despacho masivo desde tablero diario (' || p_tipo || ')'
            );
            v_despachados := v_despachados + 1;
        ELSE
            v_sin_asignar := v_sin_asignar + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'despachados', v_despachados,
        'ya_despachados', v_ya_despachados,
        'sin_asignar', v_sin_asignar
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.dispatch_daily_board(UUID, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dispatch_daily_board(UUID, DATE, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
