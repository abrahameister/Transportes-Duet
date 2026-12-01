-- ==============================================================================
-- MIGRACION: HABILITAR LETICIA GOMEZ (DENTRO DE RADIO) Y LIMPIAR FILA BASURA
-- FECHA: 2026-11-30
-- ==============================================================================

-- 1. Habilitar a Leticia Scarlet Gomez Villacura dentro de radio operacional
UPDATE public.pasajeros
SET fuera_radio = false,
    requiere_transporte = true,
    updated_at = now()
WHERE lower(nombre_completo) LIKE '%leticia%gomez%';

-- 2. Desactivar fila basura importada desde encabezado de Excel ("Horas de Recogidas y Zarpe")
UPDATE public.turnos_pasajeros tp
SET estado = 'cancelado',
    usa_movilizacion = false,
    updated_at = now()
FROM public.pasajeros p
WHERE tp.pasajero_id = p.id
  AND lower(p.nombre_completo) LIKE '%horas de recogida%';

UPDATE public.pasajeros
SET estado = 'inactivo',
    requiere_transporte = false,
    updated_at = now()
WHERE lower(nombre_completo) LIKE '%horas de recogida%';
