-- ==============================================================================
-- MIGRACION: EVITAR DUPLICADOS AL REGENERAR TABLEROS CON VIAJES DESPACHADOS
-- FECHA: 2026-12-01
-- ==============================================================================

-- 1. Limpiar duplicados actuales en Zarpes del 2026-12-02 (conservar el viaje más avanzado/asignado por bloque+etiqueta)
WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY cliente_corporativo_id, fecha_servicio, tipo_viaje, hora_zarpe, etiqueta_movil
               ORDER BY
                 CASE estado
                   WHEN 'en_curso' THEN 1
                   WHEN 'despachado' THEN 2
                   WHEN 'asignado' THEN 3
                   WHEN 'validado' THEN 4
                   ELSE 5
                 END,
                 updated_at DESC,
                 created_at DESC
           ) AS rn
    FROM public.viajes
    WHERE fecha_servicio = '2026-12-02'
      AND tipo_viaje = 'regreso'
      AND estado != 'cancelado'
)
UPDATE public.viajes v
SET estado = 'cancelado',
    publicado_cliente = false,
    updated_at = now()
FROM ranked r
WHERE v.id = r.id
  AND r.rn > 1;

-- 2. Actualizar save_daily_dispatch_plan para cancelar también viajes 'despachado' que ya no estén en el tablero guardado
--    (mantiene intactos solo viajes ya iniciados en ruta: en_curso, finalizado, etc.)
DO $fn$
DECLARE
    v_fn_def TEXT;
BEGIN
    SELECT pg_get_functiondef('public.save_daily_dispatch_plan(uuid, date, text, jsonb, text, boolean)'::regprocedure)
      INTO v_fn_def;

    IF v_fn_def IS NOT NULL THEN
        v_fn_def := replace(
            v_fn_def,
            $$AND estado IN ('solicitado', 'validado', 'asignado')$$,
            $$AND estado IN ('solicitado', 'validado', 'asignado', 'despachado')$$
        );
        EXECUTE v_fn_def;
    END IF;
END;
$fn$;
