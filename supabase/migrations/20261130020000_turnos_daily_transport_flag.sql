-- ==============================================================================
-- MIGRACION: FLAG DIARIO usa_movilizacion EN turnos_pasajeros
-- FECHA: 2026-11-30
-- PROPOSITO:
--   Permite marcar a un colaborador como "No usa movilización" solo para un día
--   específico (ej. avisó con previo aviso) sin alterar su configuración fija
--   en pasajeros.requiere_transporte ni cancelar su turno del rol.
-- ==============================================================================

ALTER TABLE public.turnos_pasajeros
    ADD COLUMN IF NOT EXISTS usa_movilizacion BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN public.turnos_pasajeros.usa_movilizacion IS
    'Indica si el pasajero utiliza movilización en esta fecha puntual (independiente de pasajeros.requiere_transporte).';

-- Permitir a DISPATCHER actualizar turnos_pasajeros (ej. activar/desactivar usa_movilizacion del día)
DROP POLICY IF EXISTS "turnos_dispatcher_update" ON public.turnos_pasajeros;
CREATE POLICY "turnos_dispatcher_update"
    ON public.turnos_pasajeros
    FOR UPDATE TO authenticated
    USING (get_auth_rol() = 'DISPATCHER')
    WITH CHECK (get_auth_rol() = 'DISPATCHER');
