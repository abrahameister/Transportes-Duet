import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  UploadCloud,
  Sparkles,
  Save,
  Send,
  Eye,
  Edit3,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Users,
  CheckCircle2,
  Clock,
  Loader2,
  X,
  Search,
  MapPin,
  Mail,
  Truck,
  AlertTriangle
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../context/AppContext';
import { useToast } from '../ui/Toast';
import {
  buildSuggestedDailyBlocks,
  suggestPickupTimesForMovil,
  formatTimeShort,
  formatSpanishDateHeader,
  getSpanishMonthName,
  isComunaFueraDeRadio,
  type BoardType,
  type BoardMovil,
  type BoardPassengerRow,
  type DailyScheduleBoardData,
  type DailyShiftInput
} from '../../lib/scheduleBoardUtils';
import { DailyScheduleBoard } from '../common/DailyScheduleBoard';
import { AccionaRosterImporterModal } from '../common/AccionaRosterImporterModal';

interface EditableBlock {
  id: string;
  hora_bloque: string; // HH:MM
  moviles: BoardMovil[];
}

interface PasajeroCatalogo {
  id: string;
  nombre_completo: string;
  rut: string;
  telefono: string | null;
  direccion_defecto: string | null;
  comuna: string | null;
  area: string | null;
  requiere_transporte: boolean;
  fuera_radio: boolean;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export const ProgramacionDiariaAccionaView: React.FC = () => {
  const { clientes, conductores, vehiculos, refrescarDatos } = useApp();
  const toast = useToast();

  // Seleccionar Acciona por defecto si existe en clientes
  const defaultClienteId = useMemo(() => {
    const acciona = clientes.find(c =>
      (c.nombreCorporativo || c.nombre_corporativo || '').toLowerCase().includes('acciona')
    );
    return acciona?.id || clientes[0]?.id || '';
  }, [clientes]);

  const [clienteId, setClienteId] = useState<string>(defaultClienteId);
  const [fecha, setFecha] = useState<string>(getTodayIso());
  const [tipo, setTipo] = useState<BoardType>('recogidas');
  const [viewMode, setViewMode] = useState<'editor' | 'turnos' | 'preview'>('editor');

  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [dispatching, setDispatching] = useState<boolean>(false);
  const [publicadoCliente, setPublicadoCliente] = useState<boolean>(false);
  const [sedeNombre, setSedeNombre] = useState<string>('Aeropuerto de Concepción');
  const [notaProgramacion, setNotaProgramacion] = useState<string>('');
  const [maxPaxMovil, setMaxPaxMovil] = useState<number>(7);

  const [blocks, setBlocks] = useState<EditableBlock[]>([]);
  const [turnosDia, setTurnosDia] = useState<DailyShiftInput[]>([]);
  const [fechasCargadas, setFechasCargadas] = useState<Array<{ fecha: string; total: number }>>([]);
  const [enviosDia, setEnviosDia] = useState<any[]>([]);
  const [pasajerosCatalogo, setPasajerosCatalogo] = useState<PasajeroCatalogo[]>([]);

  const [showImporterModal, setShowImporterModal] = useState<boolean>(false);
  const [showNominaDrawer, setShowNominaDrawer] = useState<boolean>(false);
  const [showConfirmRegenerateModal, setShowConfirmRegenerateModal] = useState<boolean>(false);
  const [nominaSearch, setNominaSearch] = useState<string>('');
  const [turnosSearch, setTurnosSearch] = useState<string>('');
  const [savingPaxId, setSavingPaxId] = useState<string | null>(null);
  const [togglingTurnoId, setTogglingTurnoId] = useState<string | null>(null);
  const [expandedAddressKeys, setExpandedAddressKeys] = useState<Record<string, boolean>>({});

  const toggleAddressVisible = (key: string) => {
    setExpandedAddressKeys(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // Modal de envío de correo vía Resend
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [emailAsunto, setEmailAsunto] = useState<string>('');
  const [emailDestinatarios, setEmailDestinatarios] = useState<string[]>([]);
  const [emailNuevoDest, setEmailNuevoDest] = useState<string>('');
  const [emailNotaExtra, setEmailNotaExtra] = useState<string>('');
  const [emailAutoPublish, setEmailAutoPublish] = useState<boolean>(true);
  const [sendingEmail, setSendingEmail] = useState<boolean>(false);

  // Mantener clienteId sincronizado cuando carguen clientes
  useEffect(() => {
    if (!clienteId && defaultClienteId) {
      setClienteId(defaultClienteId);
    }
  }, [clienteId, defaultClienteId]);

  const activeCliente = useMemo(
    () => clientes.find(c => c.id === clienteId),
    [clientes, clienteId]
  );

  const activeClienteNombre =
    activeCliente?.nombreCorporativo || activeCliente?.nombre_corporativo || 'Cliente';

  const loadDayData = useCallback(async () => {
    if (!clienteId || !fecha) return;
    setLoading(true);
    try {
      const [boardRes, turnosRes, paxRes, fechasRes, enviosRes] = await Promise.all([
        supabase.rpc('get_daily_schedule_board', {
          p_cliente_id: clienteId,
          p_fecha: fecha,
          p_tipo: tipo
        }),
        supabase
          .from('turnos_pasajeros')
          .select(
            'id, pasajero_id, fecha, hora_entrada, hora_salida, salida_dia_siguiente, direccion_recogida, area, estado, usa_movilizacion, pasajero:pasajeros(id, nombre_completo, comuna, direccion_defecto, area, requiere_transporte, fuera_radio)'
          )
          .eq('cliente_corporativo_id', clienteId)
          .eq('fecha', fecha)
          .neq('estado', 'cancelado'),
        supabase
          .from('pasajeros')
          .select('id, nombre_completo, rut, telefono, direccion_defecto, comuna, area, requiere_transporte, fuera_radio')
          .eq('cliente_corporativo_id', clienteId)
          .eq('estado', 'activo')
          .order('nombre_completo', { ascending: true }),
        supabase
          .from('turnos_pasajeros')
          .select('fecha')
          .eq('cliente_corporativo_id', clienteId)
          .neq('estado', 'cancelado')
          .order('fecha', { ascending: true })
          .limit(3000),
        supabase
          .from('envios_programacion')
          .select('id, tipo, asunto, destinatarios, estado, error_detalle, created_at')
          .eq('cliente_corporativo_id', clienteId)
          .eq('fecha', fecha)
          .order('created_at', { ascending: false })
          .limit(10)
      ]);

      setEnviosDia(enviosRes.data || []);

      if (fechasRes.data) {
        const counts = new Map<string, number>();
        for (const row of fechasRes.data as Array<{ fecha: string }>) {
          if (row.fecha) {
            counts.set(row.fecha, (counts.get(row.fecha) || 0) + 1);
          }
        }
        setFechasCargadas(
          [...counts.entries()].map(([f, total]) => ({ fecha: f, total }))
        );
      } else {
        setFechasCargadas([]);
      }

      if (paxRes.data) {
        setPasajerosCatalogo(paxRes.data as PasajeroCatalogo[]);
      }

      if (turnosRes.data) {
        const mappedTurnos: DailyShiftInput[] = (turnosRes.data as any[]).map(t => ({
          turno_id: t.id,
          pasajero_id: t.pasajero_id,
          nombre: t.pasajero?.nombre_completo || 'Pasajero',
          area: t.area || t.pasajero?.area || null,
          comuna: t.pasajero?.comuna || null,
          direccion: t.direccion_recogida || t.pasajero?.direccion_defecto || null,
          hora_entrada: formatTimeShort(t.hora_entrada) || '05:00',
          hora_salida: formatTimeShort(t.hora_salida),
          salida_dia_siguiente: Boolean(t.salida_dia_siguiente),
          requiere_transporte: t.pasajero?.requiere_transporte !== false,
          usa_movilizacion: t.usa_movilizacion !== false,
          fuera_radio:
            Boolean(t.pasajero?.fuera_radio) ||
            isComunaFueraDeRadio(t.pasajero?.comuna, t.direccion_recogida || t.pasajero?.direccion_defecto)
        }));
        setTurnosDia(mappedTurnos);
      } else {
        setTurnosDia([]);
      }

      if (boardRes.error) {
        console.error('Error cargando tablero diario:', boardRes.error);
        toast.error('No se pudo cargar el tablero: ' + boardRes.error.message, 'Error');
        setBlocks([]);
      } else if (boardRes.data) {
        const boardData = boardRes.data as DailyScheduleBoardData;
        setSedeNombre(boardData.sede_nombre || 'Aeropuerto');
        setPublicadoCliente(Boolean(boardData.publicado_cliente));
        const mes = getSpanishMonthName(fecha);
        const defaultNota =
          tipo === 'recogidas'
            ? `Hora de salida según rol de turnos ${mes}`.trim()
            : `Horarios de zarpe según rol de turnos ${mes}`.trim();
        setNotaProgramacion(boardData.nota_programacion || defaultNota);

        // Agrupar viajes existentes por bloque
        const grouped = new Map<string, BoardMovil[]>();
        for (const v of boardData.viajes || []) {
          const horaKey =
            tipo === 'recogidas'
              ? formatTimeShort(v.hora_ingreso) || '05:00'
              : formatTimeShort(v.hora_zarpe) || '14:00';
          const list = grouped.get(horaKey) || [];
          list.push(v);
          grouped.set(horaKey, list);
        }

        const editableBlocks: EditableBlock[] = [...grouped.entries()].map(([hora, movs], idx) => ({
          id: `blk-${hora}-${idx}`,
          hora_bloque: hora,
          moviles: movs.sort((a, b) => (a.orden_movil || 1) - (b.orden_movil || 1))
        }));

        setBlocks(editableBlocks);
      }
    } catch (err: any) {
      console.error('Excepción cargando programación diaria:', err);
      toast.error('Error cargando programación: ' + (err?.message || err), 'Error');
    } finally {
      setLoading(false);
    }
  }, [clienteId, fecha, tipo, toast]);

  useEffect(() => {
    loadDayData();
  }, [loadDayData]);

  // IDs de pasajeros ya ubicados en algún móvil del tablero actual
  const assignedPassengerIds = useMemo(() => {
    const set = new Set<string>();
    for (const b of blocks) {
      for (const m of b.moviles) {
        for (const p of m.pasajeros) {
          set.add(p.pasajero_id);
        }
      }
    }
    return set;
  }, [blocks]);

  const unassignedTurnos = useMemo(
    () =>
      turnosDia.filter(
        t =>
          t.requiere_transporte !== false &&
          t.usa_movilizacion !== false &&
          t.fuera_radio !== true &&
          !assignedPassengerIds.has(t.pasajero_id)
      ),
    [turnosDia, assignedPassengerIds]
  );

  const turnosConTransporteCount = useMemo(
    () =>
      turnosDia.filter(
        t => t.requiere_transporte !== false && t.usa_movilizacion !== false && t.fuera_radio !== true
      ).length,
    [turnosDia]
  );

  const paxSinComunaCount = useMemo(
    () =>
      pasajerosCatalogo.filter(
        p => p.requiere_transporte && (!p.comuna || !p.comuna.trim())
      ).length,
    [pasajerosCatalogo]
  );

  // Construir objeto DailyScheduleBoardData en vivo para la Vista Previa
  const previewBoardData: DailyScheduleBoardData = useMemo(() => {
    const flatViajes: BoardMovil[] = [];
    for (const b of blocks) {
      b.moviles.forEach((m, mIdx) => {
        if (m.pasajeros.length === 0) return;
        const condObj = conductores.find(c => c.id === m.conductor_id);
        const vehObj = vehiculos.find(v => v.id === m.vehiculo_id);
        flatViajes.push({
          ...m,
          orden_movil: mIdx + 1,
          hora_ingreso: tipo === 'recogidas' ? b.hora_bloque : null,
          hora_zarpe: tipo === 'zarpes' ? m.hora_zarpe || b.hora_bloque : null,
          conductor_nombre: condObj?.nombreCompleto || m.conductor_nombre || null,
          vehiculo_patente: vehObj?.patente || vehObj?.placa || m.vehiculo_patente || null
        });
      });
    }

    return {
      cliente_id: clienteId,
      cliente_nombre: activeClienteNombre,
      emails_notificacion: activeCliente?.emails_notificacion || activeCliente?.emailsNotificacion || [],
      sede_nombre: sedeNombre,
      fecha,
      tipo,
      nota_programacion: notaProgramacion,
      publicado_cliente: publicadoCliente,
      viajes: flatViajes
    };
  }, [
    blocks,
    conductores,
    vehiculos,
    tipo,
    clienteId,
    activeClienteNombre,
    activeCliente,
    sedeNombre,
    fecha,
    notaProgramacion,
    publicadoCliente
  ]);

  const executeGenerateProposal = () => {
    const suggested = buildSuggestedDailyBlocks(turnosDia, tipo, maxPaxMovil);
    setBlocks(
      suggested.map((b, idx) => ({
        id: `blk-gen-${b.hora_bloque}-${idx}`,
        hora_bloque: b.hora_bloque,
        moviles: b.moviles
      }))
    );
    setShowConfirmRegenerateModal(false);
    toast.success(`Propuesta generada con ${suggested.length} bloque(s) horario(s).`, 'Propuesta Lista');
  };

  const handleGenerateProposal = () => {
    if (turnosDia.length === 0) {
      toast.warning('No hay turnos importados para esta fecha. Sube primero el rol Excel de Acciona.', 'Sin turnos');
      return;
    }
    if (blocks.length > 0) {
      setShowConfirmRegenerateModal(true);
      return;
    }
    executeGenerateProposal();
  };

  const handleAddBlock = () => {
    const defaultHora = tipo === 'recogidas' ? '05:00' : '14:00';
    setBlocks(prev => [
      ...prev,
      {
        id: `blk-${Date.now()}`,
        hora_bloque: defaultHora,
        moviles: [
          {
            etiqueta_movil: 'Móvil 01',
            orden_movil: 1,
            hora_ingreso: tipo === 'recogidas' ? defaultHora : null,
            hora_llegada_estimada: tipo === 'recogidas' ? '04:55' : null,
            hora_zarpe: tipo === 'zarpes' ? defaultHora : null,
            pasajeros: []
          }
        ]
      }
    ]);
  };

  const handleRemoveBlock = (blockId: string) => {
    setBlocks(prev => prev.filter(b => b.id !== blockId));
  };

  const handleUpdateBlockHora = (blockId: string, newHora: string) => {
    setBlocks(prev =>
      prev.map(b =>
        b.id === blockId
          ? {
              ...b,
              hora_bloque: newHora,
              moviles: b.moviles.map(m => ({
                ...m,
                hora_ingreso: tipo === 'recogidas' ? newHora : m.hora_ingreso,
                hora_zarpe: tipo === 'zarpes' ? newHora : m.hora_zarpe
              }))
            }
          : b
      )
    );
  };

  const handleAddMovil = (blockId: string) => {
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        const nextNum = b.moviles.length + 1;
        return {
          ...b,
          moviles: [
            ...b.moviles,
            {
              etiqueta_movil: `Móvil ${String(nextNum).padStart(2, '0')}`,
              orden_movil: nextNum,
              hora_ingreso: tipo === 'recogidas' ? b.hora_bloque : null,
              hora_llegada_estimada: tipo === 'recogidas' ? b.moviles[0]?.hora_llegada_estimada || null : null,
              hora_zarpe: tipo === 'zarpes' ? b.hora_bloque : null,
              pasajeros: []
            }
          ]
        };
      })
    );
  };

  const handleRemoveMovil = (blockId: string, movilIdx: number) => {
    setBlocks(prev =>
      prev.map(b =>
        b.id === blockId
          ? { ...b, moviles: b.moviles.filter((_, i) => i !== movilIdx) }
          : b
      )
    );
  };

  const handleUpdateMovil = (blockId: string, movilIdx: number, patch: Partial<BoardMovil>) => {
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => (i === movilIdx ? { ...m, ...patch } : m))
        };
      })
    );
  };

  const handleSuggestTimesForMovil = (blockId: string, movilIdx: number) => {
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => {
            if (i !== movilIdx || m.pasajeros.length === 0) return m;
            const sug = suggestPickupTimesForMovil(b.hora_bloque, m.pasajeros.length);
            return {
              ...m,
              hora_llegada_estimada: sug.hora_llegada_estimada,
              pasajeros: m.pasajeros.map((p, pIdx) => ({
                ...p,
                hora_recogida: sug.horas_recogida[pIdx]
              }))
            };
          })
        };
      })
    );
  };

  const handleAddPassengerToMovil = (blockId: string, movilIdx: number, pasajeroId: string) => {
    if (!pasajeroId) return;
    const turno = turnosDia.find(t => t.pasajero_id === pasajeroId);
    const paxCatalog = pasajerosCatalogo.find(p => p.id === pasajeroId);
    if (!turno && !paxCatalog) return;

    const newRow: BoardPassengerRow = {
      pasajero_id: pasajeroId,
      turno_id: turno?.turno_id || null,
      orden: 999,
      nombre: turno?.nombre || paxCatalog?.nombre_completo || 'Pasajero',
      area: turno?.area || paxCatalog?.area || null,
      comuna: turno?.comuna || paxCatalog?.comuna || '',
      direccion: turno?.direccion || paxCatalog?.direccion_defecto || '',
      hora_recogida: null,
      hora_salida: turno ? turno.hora_salida : null, // Si es extra sin turno -> "Por confirmar"
      salida_dia_siguiente: turno ? turno.salida_dia_siguiente : false
    };

    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => {
            if (i !== movilIdx) return m;
            if (m.pasajeros.some(p => p.pasajero_id === pasajeroId)) return m;
            const nextPax = [...m.pasajeros, newRow].map((p, idx) => ({ ...p, orden: idx + 1 }));
            return { ...m, pasajeros: nextPax };
          })
        };
      })
    );
  };

  const handleUpdatePassenger = (
    blockId: string,
    movilIdx: number,
    paxIdx: number,
    patch: Partial<BoardPassengerRow>
  ) => {
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => {
            if (i !== movilIdx) return m;
            return {
              ...m,
              pasajeros: m.pasajeros.map((p, j) => (j === paxIdx ? { ...p, ...patch } : p))
            };
          })
        };
      })
    );
  };

  const handleMovePassengerOrder = (blockId: string, movilIdx: number, paxIdx: number, direction: -1 | 1) => {
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => {
            if (i !== movilIdx) return m;
            const target = paxIdx + direction;
            if (target < 0 || target >= m.pasajeros.length) return m;
            const copy = [...m.pasajeros];
            const [item] = copy.splice(paxIdx, 1);
            copy.splice(target, 0, item);
            return { ...m, pasajeros: copy.map((p, idx) => ({ ...p, orden: idx + 1 })) };
          })
        };
      })
    );
  };

  const handleTransferPassengerMovil = (
    blockId: string,
    fromMovilIdx: number,
    paxIdx: number,
    toMovilIdx: number
  ) => {
    if (fromMovilIdx === toMovilIdx) return;
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        const movingPax = b.moviles[fromMovilIdx]?.pasajeros[paxIdx];
        if (!movingPax) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => {
            if (i === fromMovilIdx) {
              return {
                ...m,
                pasajeros: m.pasajeros
                  .filter((_, j) => j !== paxIdx)
                  .map((p, idx) => ({ ...p, orden: idx + 1 }))
              };
            }
            if (i === toMovilIdx) {
              return {
                ...m,
                pasajeros: [...m.pasajeros, movingPax].map((p, idx) => ({ ...p, orden: idx + 1 }))
              };
            }
            return m;
          })
        };
      })
    );
  };

  const handleRemovePassenger = (blockId: string, movilIdx: number, paxIdx: number) => {
    setBlocks(prev =>
      prev.map(b => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          moviles: b.moviles.map((m, i) => {
            if (i !== movilIdx) return m;
            return {
              ...m,
              pasajeros: m.pasajeros
                .filter((_, j) => j !== paxIdx)
                .map((p, idx) => ({ ...p, orden: idx + 1 }))
            };
          })
        };
      })
    );
  };

  const handleSavePlan = async (publicar: boolean) => {
    if (!clienteId || !fecha) return;
    setSaving(true);
    try {
      const payloadBloques = blocks
        .map(b => ({
          hora_bloque: b.hora_bloque,
          moviles: b.moviles
            .filter(m => m.pasajeros.length > 0)
            .map((m, mIdx) => ({
              viaje_id: m.viaje_id || null,
              etiqueta_movil: m.etiqueta_movil || `Móvil ${String(mIdx + 1).padStart(2, '0')}`,
              orden_movil: mIdx + 1,
              hora_llegada_estimada: tipo === 'recogidas' ? m.hora_llegada_estimada || null : null,
              hora_zarpe: tipo === 'zarpes' ? m.hora_zarpe || b.hora_bloque : null,
              conductor_id: m.conductor_id || null,
              vehiculo_id: m.vehiculo_id || null,
              pasajeros: m.pasajeros.map((p, pIdx) => ({
                pasajero_id: p.pasajero_id,
                turno_id: p.turno_id || null,
                orden: pIdx + 1,
                direccion: p.direccion || null,
                comuna: p.comuna || null,
                hora_recogida: tipo === 'recogidas' ? p.hora_recogida || null : null,
                hora_salida: p.hora_salida || null,
                salida_dia_siguiente: Boolean(p.salida_dia_siguiente)
              }))
            }))
        }))
        .filter(b => b.moviles.length > 0);

      const { data, error } = await supabase.rpc('save_daily_dispatch_plan', {
        p_cliente_id: clienteId,
        p_fecha: fecha,
        p_tipo: tipo,
        p_bloques: payloadBloques,
        p_nota_programacion: notaProgramacion || null,
        p_publicar: publicar
      });

      if (error) throw error;

      toast.success(
        publicar
          ? `Programación publicada al cliente (${data?.viajes_guardados || 0} móvil/es). Ya está visible en el Portal Cliente.`
          : `Borrador guardado correctamente (${data?.viajes_guardados || 0} móvil/es).`,
        publicar ? 'Publicado al Cliente' : 'Borrador Guardado'
      );

      await loadDayData();
      if (refrescarDatos) {
        await refrescarDatos();
      }
      return true;
    } catch (err: any) {
      console.error('Error guardando tablero diario:', err);
      toast.error('Error al guardar: ' + (err?.message || err), 'Error de Guardado');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDispatchBoard = async () => {
    if (!clienteId || !fecha) return;
    setDispatching(true);
    try {
      const { data, error } = await supabase.rpc('dispatch_daily_board', {
        p_cliente_id: clienteId,
        p_fecha: fecha,
        p_tipo: tipo
      });
      if (error) throw error;

      const desp = Number(data?.despachados || 0);
      const yaDesp = Number(data?.ya_despachados || 0);
      const sinAsig = Number(data?.sin_asignar || 0);

      if (desp > 0) {
        toast.success(
          `Se despacharon ${desp} móvil(es) a la App de Conductores.${sinAsig > 0 ? ` (${sinAsig} móvil/es quedaron pendientes por falta de conductor/vehículo).` : ''}`,
          'Despacho Masivo'
        );
      } else if (yaDesp > 0) {
        toast.info(
          `Los ${yaDesp} móvil(es) asignados ya estaban despachados.${sinAsig > 0 ? ` (${sinAsig} sin conductor/vehículo).` : ''}`,
          'Sin Pendientes'
        );
      } else {
        toast.warning(
          'No hay móviles guardados con Conductor y Vehículo asignados para despachar. Guarda primero la programación con chofer y vehículo.',
          'Falta Asignación'
        );
      }

      await loadDayData();
      if (refrescarDatos) await refrescarDatos();
    } catch (err: any) {
      toast.error('Error al despachar móviles: ' + (err?.message || err), 'Fallo de Despacho');
    } finally {
      setDispatching(false);
    }
  };

  const handleOpenEmailModal = () => {
    const hasMoviles = blocks.some(b => b.moviles.some(m => m.pasajeros.length > 0));
    if (!hasMoviles) {
      toast.warning('Agrega o genera al menos un móvil con pasajeros antes de enviar el correo.', 'Tablero Vacío');
      return;
    }
    const fechaTxt = formatSpanishDateHeader(fecha);
    const defaultSubj =
      tipo === 'recogidas'
        ? `Recogidas ${sedeNombre} — ${fechaTxt} (${activeClienteNombre})`
        : `Zarpes ${sedeNombre} — ${fechaTxt} (${activeClienteNombre})`;
    setEmailAsunto(defaultSubj);

    const configured: string[] = Array.isArray(activeCliente?.emailsNotificacion)
      ? activeCliente.emailsNotificacion
      : Array.isArray(activeCliente?.emails_notificacion)
        ? activeCliente.emails_notificacion
        : [];
    const fallbackContact = activeCliente?.contactoEmail || activeCliente?.contacto_email;
    const initialList = configured.length > 0 ? [...configured] : fallbackContact ? [fallbackContact] : [];
    setEmailDestinatarios(initialList);
    setEmailNuevoDest('');
    setEmailNotaExtra('');
    setEmailAutoPublish(true);
    setShowEmailModal(true);
  };

  const handleAddEmailDest = () => {
    const clean = emailNuevoDest.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      toast.warning('Ingresa un correo electrónico válido.', 'Correo Inválido');
      return;
    }
    if (!emailDestinatarios.includes(clean)) {
      setEmailDestinatarios(prev => [...prev, clean]);
    }
    setEmailNuevoDest('');
  };

  const handleConfirmSendEmail = async () => {
    if (emailDestinatarios.length === 0) {
      toast.warning('Debes agregar al menos un correo destinatario.', 'Destinatario Requerido');
      return;
    }
    setSendingEmail(true);
    try {
      // Asegurar que lo último editado en pantalla esté guardado (y publicado si el check está activo)
      const savedOk = await handleSavePlan(emailAutoPublish ? true : publicadoCliente);
      if (!savedOk) {
        setSendingEmail(false);
        return;
      }

      const { data, error: edgeError } = await supabase.functions.invoke('send-schedule-email', {
        body: {
          cliente_id: clienteId,
          fecha,
          tipo,
          destinatarios: emailDestinatarios,
          asunto: emailAsunto.trim() || undefined,
          nota_extra: emailNotaExtra.trim() || undefined
        }
      });

      if (edgeError) {
        let msg = edgeError.message || 'Error desconocido al invocar envío de correo.';
        try {
          if ((edgeError as any).context && typeof (edgeError as any).context.json === 'function') {
            const errBody = await (edgeError as any).context.json();
            msg = errBody?.error || errBody?.message || msg;
          }
        } catch {
          // mantener msg original
        }
        throw new Error(msg);
      }

      toast.success(
        `Correo de ${tipo === 'recogidas' ? 'Recogidas' : 'Zarpes'} enviado con éxito vía Resend a ${data?.destinatarios?.length || emailDestinatarios.length} destinatario(s).`,
        'Correo Enviado'
      );
      setShowEmailModal(false);
      await loadDayData();
    } catch (err: any) {
      console.error('Error enviando correo Resend:', err);
      toast.error('No se pudo enviar el correo: ' + (err?.message || err), 'Error de Envío');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSavePasajeroQuick = async (pax: PasajeroCatalogo) => {
    setSavingPaxId(pax.id);
    try {
      const { error } = await supabase
        .from('pasajeros')
        .update({
          comuna: pax.comuna || null,
          direccion_defecto: pax.direccion_defecto || null,
          telefono: pax.telefono || null,
          requiere_transporte: pax.requiere_transporte,
          updated_at: new Date().toISOString()
        })
        .eq('id', pax.id);

      if (error) throw error;
      toast.success(`Datos de ${pax.nombre_completo} actualizados.`, 'Nómina');
    } catch (err: any) {
      toast.error('Error guardando pasajero: ' + (err?.message || err), 'Error');
    } finally {
      setSavingPaxId(null);
    }
  };

  const handleToggleTurnoMovilizacion = async (turno: DailyShiftInput) => {
    const nextValue = turno.usa_movilizacion === false;
    setTogglingTurnoId(turno.turno_id);
    try {
      const { error } = await supabase
        .from('turnos_pasajeros')
        .update({
          usa_movilizacion: nextValue,
          updated_at: new Date().toISOString()
        })
        .eq('id', turno.turno_id);

      if (error) throw error;

      setTurnosDia(prev =>
        prev.map(item =>
          item.turno_id === turno.turno_id ? { ...item, usa_movilizacion: nextValue } : item
        )
      );

      // Si avisó que no usa movilización hoy, quitarlo también del borrador de móviles si estaba incluido
      if (!nextValue) {
        setBlocks(prev =>
          prev.map(b => ({
            ...b,
            moviles: b.moviles.map(m => ({
              ...m,
              pasajeros: m.pasajeros
                .filter(p => p.pasajero_id !== turno.pasajero_id)
                .map((p, idx) => ({ ...p, orden: idx + 1 }))
            }))
          }))
        );
      }

      toast.success(
        nextValue
          ? `${turno.nombre} incluido nuevamente en movilización para este día.`
          : `${turno.nombre} marcado como "No usa movilización" solo para este día.`,
        'Movilización del Día'
      );
    } catch (err: any) {
      toast.error('No se pudo actualizar el turno: ' + (err?.message || err), 'Error');
    } finally {
      setTogglingTurnoId(null);
    }
  };

  const filteredTurnosDia = useMemo(() => {
    const q = turnosSearch.trim().toLowerCase();
    const list = !q
      ? turnosDia
      : turnosDia.filter(
          t =>
            t.nombre.toLowerCase().includes(q) ||
            (t.comuna || '').toLowerCase().includes(q) ||
            (t.area || '').toLowerCase().includes(q) ||
            t.hora_entrada.includes(q)
        );
    return [...list].sort(
      (a, b) => a.hora_entrada.localeCompare(b.hora_entrada) || a.nombre.localeCompare(b.nombre)
    );
  }, [turnosDia, turnosSearch]);

  const filteredNomina = useMemo(() => {
    const q = nominaSearch.trim().toLowerCase();
    if (!q) return pasajerosCatalogo;
    return pasajerosCatalogo.filter(
      p =>
        p.nombre_completo.toLowerCase().includes(q) ||
        (p.rut || '').toLowerCase().includes(q) ||
        (p.comuna || '').toLowerCase().includes(q) ||
        (p.area || '').toLowerCase().includes(q)
    );
  }, [pasajerosCatalogo, nominaSearch]);

  const activeConductores = conductores.filter(c => c.estadoWFM !== 'inactivo');
  const activeVehiculos = vehiculos.filter(v => (v.estadoOperativo || v.estado) === 'operativo');

  return (
    <div className="space-y-5">
      {/* Barra superior de control: Cliente + Fecha + Tipo + Importador */}
      <div className="enterprise-card p-4 sm:p-5 space-y-4 bg-white dark:bg-[#161D27]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-[#212A38] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Programación Diaria — Recogidas y Zarpes
              </h3>
              {blocks.length > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    publicadoCliente
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  }`}
                >
                  {publicadoCliente ? '● Publicado al Cliente' : '● Borrador'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Importa el rol Excel mensual del cliente, arma los móviles del día y publica el tablero de Recogidas o Zarpes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNominaDrawer(true)}
              disabled={!clienteId}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-white dark:bg-[#0D1117] hover:bg-slate-50 dark:hover:bg-[#212A38] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-500" />
              <span>Nómina y Comunas</span>
              {paxSinComunaCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                  {paxSinComunaCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!clienteId) {
                  toast.warning('Selecciona primero un cliente corporativo.', 'Cliente Requerido');
                  return;
                }
                setShowImporterModal(true);
              }}
              className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Subir Rol Excel Acciona</span>
            </button>
          </div>
        </div>

        {/* Filtros de trabajo */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block mb-1">
              Cliente Corporativo
            </label>
            <select
              value={clienteId}
              onChange={e => setClienteId(e.target.value)}
              className="enterprise-input w-full text-xs font-semibold"
            >
              {clientes.map(cl => (
                <option key={cl.id} value={cl.id}>
                  {cl.nombreCorporativo || cl.nombre_corporativo}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block mb-1">
              Fecha de Operación
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFecha(f => shiftIsoDate(f, -1))}
                className="px-2 py-2 rounded border border-slate-300 dark:border-[#303B4E] text-xs font-bold hover:bg-slate-100 dark:hover:bg-[#212A38] cursor-pointer"
                title="Día anterior"
              >
                ‹
              </button>
              <input
                type="date"
                value={fecha}
                onChange={e => setFecha(e.target.value)}
                className="enterprise-input flex-1 text-xs font-mono font-bold"
              />
              <button
                type="button"
                onClick={() => setFecha(f => shiftIsoDate(f, 1))}
                className="px-2 py-2 rounded border border-slate-300 dark:border-[#303B4E] text-xs font-bold hover:bg-slate-100 dark:hover:bg-[#212A38] cursor-pointer"
                title="Día siguiente"
              >
                ›
              </button>
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block mb-1">
              Tipo de Mensaje / Tablero
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38]">
              <button
                type="button"
                onClick={() => setTipo('recogidas')}
                className={`py-1.5 px-2.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                  tipo === 'recogidas'
                    ? 'bg-[#132238] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                1. Recogidas (Ingresos)
              </button>
              <button
                type="button"
                onClick={() => setTipo('zarpes')}
                className={`py-1.5 px-2.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                  tipo === 'zarpes'
                    ? 'bg-[#132238] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                2. Zarpes (Salidas)
              </button>
            </div>
          </div>
        </div>

        {/* Barra de acciones secundarias */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#212A38]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#303B4E] overflow-hidden">
              <button
                type="button"
                onClick={() => setViewMode('editor')}
                className={`px-3 py-1.5 font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'editor'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#0D1117] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Editar Móviles</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('turnos')}
                className={`px-3 py-1.5 font-semibold inline-flex items-center gap-1.5 cursor-pointer border-x border-slate-200 dark:border-[#303B4E] ${
                  viewMode === 'turnos'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#0D1117] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Turnos Cargados ({turnosDia.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`px-3 py-1.5 font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#0D1117] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Vista Previa Cliente</span>
              </button>
            </div>

            <span className="text-slate-500 dark:text-slate-400 font-medium">
              Turnos del rol ese día: <strong className="font-mono text-slate-800 dark:text-white">{turnosDia.length}</strong>
              {unassignedTurnos.length > 0 && (
                <span className="ml-2 text-amber-600 dark:text-amber-400 font-semibold">
                  ({unassignedTurnos.length} sin asignar)
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSavePlan(false)}
              disabled={saving || loading}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-white dark:bg-[#0D1117] hover:bg-slate-50 dark:hover:bg-[#212A38] text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Guardar Borrador</span>
            </button>
            <button
              type="button"
              onClick={() => handleSavePlan(true)}
              disabled={saving || loading}
              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Publicar al Cliente</span>
            </button>
            <button
              type="button"
              onClick={handleOpenEmailModal}
              disabled={saving || loading || sendingEmail}
              className="px-3.5 py-2 rounded-lg bg-[#132238] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Mail className="w-3.5 h-3.5 text-teal-300" />
              <span>Enviar Correo ({tipo === 'recogidas' ? 'Recogidas' : 'Zarpes'})</span>
            </button>
            <button
              type="button"
              onClick={handleDispatchBoard}
              disabled={dispatching || saving || loading}
              title="Envía todos los móviles asignados de este tablero a la App de Conductores"
              className="px-3 py-2 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {dispatching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
              <span>Despachar Móviles</span>
            </button>
          </div>
        </div>

        {/* Historial de correos enviados ese día */}
        {enviosDia.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-[#212A38] flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-bold text-slate-500 dark:text-slate-400 uppercase text-[10px]">
              Correos enviados ({fecha.split('-').reverse().join('/')}):
            </span>
            {enviosDia.slice(0, 4).map(env => (
              <span
                key={env.id}
                title={env.error_detalle || `Destinatarios: ${(env.destinatarios || []).join(', ')}`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold border ${
                  env.estado === 'enviado'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                }`}
              >
                {env.estado === 'enviado' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertTriangle className="w-3 h-3" />
                )}
                <span className="capitalize">{env.tipo}</span>
                <span>·</span>
                <span className="font-mono">
                  {new Date(env.created_at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span>({(env.destinatarios || []).length})</span>
              </span>
            ))}
          </div>
        )}
        {/* Pills de fechas con turnos cargados para saltar con 1 clic */}
        {fechasCargadas.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-[#212A38] space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Fechas con turnos cargados ({fechasCargadas.length} días):
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {fechasCargadas.map(item => {
                const [, mm, dd] = item.fecha.split('-');
                const isSelected = item.fecha === fecha;
                return (
                  <button
                    key={item.fecha}
                    type="button"
                    onClick={() => setFecha(item.fecha)}
                    className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                        : 'bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#212A38] hover:border-teal-400'
                    }`}
                  >
                    {dd}/{mm} <span className="opacity-75">({item.total})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="enterprise-card p-12 text-center text-slate-500 flex flex-col items-center gap-2">
          <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
          <span className="text-xs font-semibold">Cargando turnos y programación del día...</span>
        </div>
      ) : viewMode === 'turnos' ? (
        <div className="enterprise-card bg-white dark:bg-[#161D27] overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#212A38] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Turnos del Rol Cargados — {fecha.split('-').reverse().join('/')}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Haz clic en el botón de movilización para excluir a alguien solo por hoy (ej. si avisó con previo aviso) sin afectar otros días.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={turnosSearch}
                  onChange={e => setTurnosSearch(e.target.value)}
                  placeholder="Buscar nombre, comuna u hora..."
                  className="enterprise-input pl-8 py-1.5 text-xs w-52"
                />
              </div>
              {turnosConTransporteCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('editor');
                    handleGenerateProposal();
                  }}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generar Móviles ({turnosConTransporteCount})</span>
                </button>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0D1117] text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold border-b border-slate-200 dark:border-[#212A38]">
                <tr>
                  <th className="py-2.5 px-3">Colaborador</th>
                  <th className="py-2.5 px-3">Área</th>
                  <th className="py-2.5 px-3 text-center">Ingreso</th>
                  <th className="py-2.5 px-3 text-center">Salida</th>
                  <th className="py-2.5 px-3">Sector / Comuna</th>
                  <th className="py-2.5 px-3 text-center">Movilización Hoy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#212A38]">
                {filteredTurnosDia.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      {turnosDia.length === 0
                        ? 'No hay turnos cargados para esta fecha. Selecciona una fecha de la barra superior o sube el Excel.'
                        : 'Sin coincidencias para la búsqueda.'}
                    </td>
                  </tr>
                ) : (
                  filteredTurnosDia.map(t => {
                    const excludedPermanent = t.requiere_transporte === false;
                    const outOfRadius = t.fuera_radio === true;
                    const excludedToday = t.usa_movilizacion === false;
                    const isExcluded = excludedPermanent || outOfRadius || excludedToday;
                    return (
                      <tr
                        key={t.turno_id}
                        className={`hover:bg-slate-50 dark:hover:bg-[#1C2533] ${
                          isExcluded ? 'opacity-65 bg-slate-50/70 dark:bg-[#0D1117]/60' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                          <span className={isExcluded ? 'line-through text-slate-500' : ''}>{t.nombre}</span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#212A38] text-[10px] font-bold">
                            {t.area || '-'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-teal-700 dark:text-teal-400">
                          {t.hora_entrada}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-200">
                          {t.hora_salida ? `${t.hora_salida}${t.salida_dia_siguiente ? '*' : ''}` : 'Por confirmar'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {t.comuna || <span className="italic text-slate-400">Sin comuna</span>}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {outOfRadius ? (
                            <span
                              title="Comuna fuera de radio operacional (ej. Chiguayante)"
                              className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[10px] font-bold"
                            >
                              Fuera de radio
                            </span>
                          ) : excludedPermanent ? (
                            <span
                              title="Marcado como sin transporte fijo en Nómina y Comunas"
                              className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold"
                            >
                              Fijo: No usa
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={togglingTurnoId === t.turno_id}
                              onClick={() => handleToggleTurnoMovilizacion(t)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                                excludedToday
                                  ? 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
                              }`}
                            >
                              {togglingTurnoId === t.turno_id
                                ? 'Guardando...'
                                : excludedToday
                                  ? 'No usa hoy'
                                  : 'Sí usa hoy'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : viewMode === 'preview' ? (
        <DailyScheduleBoard
          data={previewBoardData}
          emptyMessage="Aún no hay móviles con pasajeros en el borrador. Cambia a 'Editar Móviles' para generar o agregar bloques."
        />
      ) : (
        <div className="space-y-4">
          {/* Subtítulo editable y generador desde rol */}
          <div className="enterprise-card p-4 bg-white dark:bg-[#161D27] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex-1">
              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block mb-1">
                Subtítulo / Nota del Encabezado (visible en tablero y correo)
              </label>
              <input
                type="text"
                value={notaProgramacion}
                onChange={e => setNotaProgramacion(e.target.value)}
                placeholder="Ej. Hora de salida según rol de turnos Noviembre"
                className="enterprise-input w-full text-xs"
              />
            </div>

            <div className="flex flex-wrap items-end gap-2 shrink-0">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                  Máx. Pax / Móvil
                </label>
                <input
                  type="number"
                  min={1}
                  max={45}
                  value={maxPaxMovil}
                  onChange={e => setMaxPaxMovil(Math.max(1, Number(e.target.value)))}
                  className="enterprise-input w-20 text-xs font-mono font-bold text-center"
                />
              </div>

              <button
                type="button"
                onClick={handleGenerateProposal}
                disabled={turnosConTransporteCount === 0}
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generar desde Rol ({turnosConTransporteCount})</span>
              </button>

              <button
                type="button"
                onClick={handleAddBlock}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-white dark:bg-[#0D1117] hover:bg-slate-50 dark:hover:bg-[#212A38] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Bloque</span>
              </button>
            </div>
          </div>

          {/* Estado vacío con guía directa */}
          {blocks.length === 0 && (
            <div className="enterprise-card p-10 text-center space-y-3 bg-white dark:bg-[#161D27]">
              <Users className="w-10 h-10 text-slate-400 mx-auto" />
              <h4 className="text-sm font-bold text-slate-800 dark:text-white">
                {turnosDia.length > 0
                  ? `Hay ${turnosDia.length} colaboradores programados en el rol para esta fecha`
                  : 'No hay turnos cargados ni móviles creados para esta fecha'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                {turnosDia.length > 0
                  ? 'Presiona "Generar desde Rol" para agrupar automáticamente los ingresos/zarpes en móviles y luego ajustar horas o el orden de parada.'
                  : 'Sube el Excel mensual de Acciona con el botón "Subir Rol Excel Acciona" o crea un bloque manual.'}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                {turnosDia.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleGenerateProposal}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Generar Propuesta Automática</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowImporterModal(true)}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Subir Rol Excel Acciona</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Lista de bloques editables */}
          <div className="space-y-5">
            {blocks.map(block => (
              <div
                key={block.id}
                className="enterprise-card bg-white dark:bg-[#161D27] border-l-4 border-teal-600 p-4 sm:p-5 space-y-4"
              >
                {/* Header del Bloque */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#212A38] pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                      {tipo === 'recogidas' ? 'Ingreso' : 'Zarpe'}
                    </span>
                    <input
                      type="time"
                      value={block.hora_bloque}
                      onChange={e => handleUpdateBlockHora(block.id, e.target.value)}
                      className="enterprise-input py-1 px-2 text-sm font-mono font-extrabold w-28"
                    />
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {block.moviles.reduce((sum, m) => sum + m.pasajeros.length, 0)} pasajero(s) en {block.moviles.length} móvil(es)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddMovil(block.id)}
                      className="px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Agregar Móvil</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveBlock(block.id)}
                      className="p-1.5 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      title="Eliminar bloque"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Móviles dentro del bloque (1 col en móvil/tablet/notebook estándar, 2 cols en pantallas >= 1536px) */}
                <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
                  {block.moviles.map((movil, mIdx) => (
                    <div
                      key={movil.viaje_id || `${block.id}-m-${mIdx}`}
                      className="rounded-xl border border-slate-200 dark:border-[#2E3C51] bg-slate-50/80 dark:bg-[#0D1117] p-3 sm:p-4 space-y-3"
                    >
                      {/* Encabezado del Móvil (responsive sin cortes) */}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <input
                            type="text"
                            value={movil.etiqueta_movil}
                            onChange={e => handleUpdateMovil(block.id, mIdx, { etiqueta_movil: e.target.value })}
                            className="enterprise-input py-1.5 px-2.5 text-xs sm:text-sm font-extrabold text-[#0F274A] dark:text-teal-300 flex-1 min-w-0"
                            placeholder="Ej. Móvil 01 · SAN PEDRO - CCP"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveMovil(block.id, mIdx)}
                            className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0 sm:hidden"
                            title="Quitar móvil"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                          {tipo === 'recogidas' ? (
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
                              <span>Llegada:</span>
                              <input
                                type="time"
                                value={movil.hora_llegada_estimada || ''}
                                onChange={e =>
                                  handleUpdateMovil(block.id, mIdx, { hora_llegada_estimada: e.target.value })
                                }
                                className="enterprise-input py-1 px-2 text-xs font-mono font-bold w-28"
                              />
                            </label>
                          ) : (
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
                              <span>Zarpe:</span>
                              <input
                                type="time"
                                value={movil.hora_zarpe || block.hora_bloque}
                                onChange={e => handleUpdateMovil(block.id, mIdx, { hora_zarpe: e.target.value })}
                                className="enterprise-input py-1 px-2 text-xs font-mono font-bold w-28"
                              />
                            </label>
                          )}

                          {tipo === 'recogidas' && movil.pasajeros.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSuggestTimesForMovil(block.id, mIdx)}
                              className="px-2.5 py-1.5 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 text-teal-700 dark:text-teal-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="Autocalcular horas de recogida hacia atrás"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>Sugerir hrs</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveMovil(block.id, mIdx)}
                            className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            title="Quitar móvil"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Conductor y Vehículo opcionales */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={movil.conductor_id || ''}
                          onChange={e => handleUpdateMovil(block.id, mIdx, { conductor_id: e.target.value || null })}
                          className="enterprise-input py-1.5 text-xs"
                        >
                          <option value="">Conductor (opcional)</option>
                          {activeConductores.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.nombreCompleto}
                            </option>
                          ))}
                        </select>
                        <select
                          value={movil.vehiculo_id || ''}
                          onChange={e => handleUpdateMovil(block.id, mIdx, { vehiculo_id: e.target.value || null })}
                          className="enterprise-input py-1.5 text-xs"
                        >
                          <option value="">Vehículo (opcional)</option>
                          {activeVehiculos.map(v => (
                            <option key={v.id} value={v.id}>
                              {v.patente || v.placa} ({v.capacidad || v.capacidadPasajeros} pax)
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Lista compacta y responsiva de paradas (dirección oculta bajo demanda) */}
                      <div className="rounded-lg border border-slate-200 dark:border-[#212A38] bg-white dark:bg-[#161D27] overflow-hidden">
                        <div className="bg-[#0F274A] text-white px-2.5 py-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                          <span>Paradas ({movil.pasajeros.length})</span>
                          <span className="text-slate-300 font-medium normal-case text-[10px]">
                            Toca la comuna para ver dirección
                          </span>
                        </div>

                        {movil.pasajeros.length === 0 ? (
                          <div className="py-4 px-3 text-center text-xs text-slate-400">
                            Sin pasajeros en este móvil. Agrega uno abajo.
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100 dark:divide-[#212A38]">
                            {movil.pasajeros.map((pax, pIdx) => {
                              const addrKey = `${block.id}-${mIdx}-${pax.pasajero_id}-${pIdx}`;
                              const showAddr = Boolean(expandedAddressKeys[addrKey]);
                              return (
                                <div
                                  key={`${pax.pasajero_id}-${pIdx}`}
                                  className={`px-2.5 py-1.5 space-y-1.5 ${
                                    pIdx % 2 === 1 ? 'bg-slate-50/70 dark:bg-[#1A222E]/60' : ''
                                  }`}
                                >
                                  {/* Línea 1: Orden + Nombre + Comuna (clic = ver dirección) + Mover + Quitar */}
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                      <div className="inline-flex items-center gap-0.5 rounded bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#2E3C51] px-1 py-0.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleMovePassengerOrder(block.id, mIdx, pIdx, -1)}
                                          disabled={pIdx === 0}
                                          className="text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-25 cursor-pointer"
                                          title="Subir"
                                        >
                                          <ArrowUp className="w-3 h-3" />
                                        </button>
                                        <span className="text-[10px] font-mono font-bold text-[#0F274A] dark:text-white w-3.5 text-center">
                                          {pIdx + 1}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleMovePassengerOrder(block.id, mIdx, pIdx, 1)}
                                          disabled={pIdx === movil.pasajeros.length - 1}
                                          className="text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-25 cursor-pointer"
                                          title="Bajar"
                                        >
                                          <ArrowDown className="w-3 h-3" />
                                        </button>
                                      </div>

                                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                        {pax.nombre}
                                      </span>

                                      <button
                                        type="button"
                                        onClick={() => pax.direccion && toggleAddressVisible(addrKey)}
                                        disabled={!pax.direccion}
                                        title={pax.direccion ? 'Clic para ver/ocultar dirección' : 'Sin dirección registrada'}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 transition-colors ${
                                          pax.comuna
                                            ? showAddr
                                              ? 'bg-blue-600 text-white'
                                              : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100'
                                            : 'bg-amber-50 text-amber-700'
                                        } ${pax.direccion ? 'cursor-pointer' : 'cursor-default'}`}
                                      >
                                        {pax.direccion && <MapPin className="w-2.5 h-2.5 shrink-0" />}
                                        <span>{pax.comuna || 'Sin comuna'}</span>
                                      </button>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      {block.moviles.length > 1 && (
                                        <select
                                          value={mIdx}
                                          onChange={e =>
                                            handleTransferPassengerMovil(
                                              block.id,
                                              mIdx,
                                              pIdx,
                                              Number(e.target.value)
                                            )
                                          }
                                          className="enterprise-input py-0.5 px-1.5 text-[10px] font-bold w-16"
                                          title="Mover a otro móvil"
                                        >
                                          {block.moviles.map((optM, optIdx) => (
                                            <option key={optIdx} value={optIdx}>
                                              {`M${String(optIdx + 1).padStart(2, '0')} · ${optM.etiqueta_movil.replace(/^Móvil\s*\d+\s*·?\s*/i, '') || optM.etiqueta_movil}`}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleRemovePassenger(block.id, mIdx, pIdx)}
                                        className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                        title="Quitar pasajero"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  {/* Dirección desplegable solo cuando el usuario la quiere ver */}
                                  {showAddr && pax.direccion && (
                                    <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 text-[11px] text-slate-700 dark:text-slate-300">
                                      <span className="inline-flex items-center gap-1.5 min-w-0">
                                        <MapPin className="w-3 h-3 text-blue-600 shrink-0" />
                                        <span className="break-words">{pax.direccion}</span>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => toggleAddressVisible(addrKey)}
                                        className="text-[10px] text-blue-700 dark:text-blue-400 font-semibold hover:underline shrink-0 cursor-pointer"
                                      >
                                        Ocultar
                                      </button>
                                    </div>
                                  )}

                                  {/* Línea 2: Controles compactos en una sola franja */}
                                  {tipo === 'recogidas' ? (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                                      <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
                                        <span className="text-[10px] uppercase">Rec:</span>
                                        <input
                                          type="time"
                                          value={pax.hora_recogida || ''}
                                          onChange={e =>
                                            handleUpdatePassenger(block.id, mIdx, pIdx, {
                                              hora_recogida: e.target.value || null
                                            })
                                          }
                                          className="enterprise-input py-0.5 px-1.5 text-[11px] font-mono font-bold w-24"
                                        />
                                      </label>

                                      <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
                                        <span className="text-[10px] uppercase">Sal:</span>
                                        <input
                                          type="time"
                                          value={pax.hora_salida || ''}
                                          onChange={e =>
                                            handleUpdatePassenger(block.id, mIdx, pIdx, {
                                              hora_salida: e.target.value || null
                                            })
                                          }
                                          className="enterprise-input py-0.5 px-1.5 text-[11px] font-mono font-bold w-24"
                                        />
                                      </label>

                                      <div className="inline-flex items-center gap-2 text-[10px] text-slate-500 ml-auto">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleUpdatePassenger(block.id, mIdx, pIdx, {
                                              hora_salida: null,
                                              salida_dia_siguiente: false
                                            })
                                          }
                                          className={`underline cursor-pointer ${
                                            !pax.hora_salida ? 'text-amber-600 font-bold' : 'hover:text-slate-800'
                                          }`}
                                        >
                                          Por conf.
                                        </button>
                                        <label className="inline-flex items-center gap-1 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={Boolean(pax.salida_dia_siguiente)}
                                            onChange={e =>
                                              handleUpdatePassenger(block.id, mIdx, pIdx, {
                                                salida_dia_siguiente: e.target.checked
                                              })
                                            }
                                          />
                                          <span>*Día+1</span>
                                        </label>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-2">
                                      <span className="text-[10px] font-bold uppercase text-slate-500 shrink-0">
                                        Sector:
                                      </span>
                                      <input
                                        type="text"
                                        value={pax.comuna || ''}
                                        onChange={e =>
                                          handleUpdatePassenger(block.id, mIdx, pIdx, { comuna: e.target.value })
                                        }
                                        placeholder="Ej. Talcahuano"
                                        className="enterprise-input py-0.5 px-2 text-[11px] flex-1"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Agregar pasajero al móvil */}
                      <div className="pt-1">
                        <select
                          value=""
                          onChange={e => handleAddPassengerToMovil(block.id, mIdx, e.target.value)}
                          className="enterprise-input w-full py-1.5 text-[11px]"
                        >
                          <option value="">+ Agregar pasajero a {movil.etiqueta_movil}...</option>
                          {unassignedTurnos.length > 0 && (
                            <optgroup label="Turnos del día sin asignar">
                              {unassignedTurnos.map(t => (
                                <option key={`u-${t.pasajero_id}`} value={t.pasajero_id}>
                                  {t.nombre} ({t.hora_entrada} - {t.hora_salida || 'Por conf.'}) {t.comuna ? `· ${t.comuna}` : ''}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="Toda la nómina del cliente (extras / excepciones)">
                            {pasajerosCatalogo
                              .filter(p => !assignedPassengerIds.has(p.id))
                              .map(p => (
                                <option key={`all-${p.id}`} value={p.id}>
                                  {p.nombre_completo} {p.area ? `[${p.area}]` : ''} {p.comuna ? `· ${p.comuna}` : ''}
                                </option>
                              ))}
                          </optgroup>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Importador Excel Acciona */}
      {showImporterModal && clienteId && (
        <AccionaRosterImporterModal
          clienteId={clienteId}
          clienteNombre={activeClienteNombre}
          onClose={() => setShowImporterModal(false)}
          onImported={res => {
            setShowImporterModal(false);
            toast.success(
              `Rol importado: ${res.turnos_creados} turnos nuevos, ${res.turnos_actualizados} actualizados, ${res.turnos_cancelados} pasados a libre.`,
              'Rol Acciona Cargado'
            );
            if (res.fechaInicio && res.fechaInicio !== fecha) {
              setFecha(res.fechaInicio);
            } else {
              loadDayData();
            }
          }}
        />
      )}

      {/* Drawer rápido: Completar Comunas / Direcciones / Transporte de la Nómina */}
      {showNominaDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl bg-white dark:bg-[#161D27] h-full shadow-2xl flex flex-col border-l border-slate-200 dark:border-[#212A38]">
            <div className="p-4 border-b border-slate-200 dark:border-[#212A38] bg-[#132238] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Nómina, Comunas y Transporte — {activeClienteNombre}</h3>
                <p className="text-[11px] text-slate-300">
                  La comuna se muestra en el correo de Zarpes; la dirección solo la ven Operaciones y el Conductor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNominaDrawer(false);
                  loadDayData();
                }}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117]">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={nominaSearch}
                  onChange={e => setNominaSearch(e.target.value)}
                  placeholder="Buscar colaborador por nombre, RUT, área o comuna..."
                  className="enterprise-input w-full pl-9 text-xs"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
              {filteredNomina.map(pax => (
                <div
                  key={pax.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-[#212A38] bg-slate-50/50 dark:bg-[#0D1117] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">{pax.nombre_completo}</span>
                      <span className="ml-2 text-[10px] font-mono text-slate-500">{pax.rut}</span>
                      {pax.area && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#212A38] text-[10px] font-bold">
                          {pax.area}
                        </span>
                      )}
                      {pax.fuera_radio && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                          FUERA RADIO
                        </span>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pax.requiere_transporte}
                        onChange={e =>
                          setPasajerosCatalogo(prev =>
                            prev.map(item =>
                              item.id === pax.id ? { ...item, requiere_transporte: e.target.checked } : item
                            )
                          )
                        }
                      />
                      <span>Usa transporte</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={pax.comuna || ''}
                      onChange={e =>
                        setPasajerosCatalogo(prev =>
                          prev.map(item => (item.id === pax.id ? { ...item, comuna: e.target.value } : item))
                        )
                      }
                      placeholder="Sector / Comuna (ej. Talcahuano)"
                      className="enterprise-input sm:col-span-4 py-1 text-xs"
                    />
                    <input
                      type="text"
                      value={pax.direccion_defecto || ''}
                      onChange={e =>
                        setPasajerosCatalogo(prev =>
                          prev.map(item =>
                            item.id === pax.id ? { ...item, direccion_defecto: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Dirección de recogida (privada)"
                      className="enterprise-input sm:col-span-6 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleSavePasajeroQuick(pax)}
                      disabled={savingPaxId === pax.id}
                      className="sm:col-span-2 py-1.5 px-2 rounded bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {savingPaxId === pax.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      <span>Guardar</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Modal de Confirmación y Envío de Correo vía Resend */}
      {showEmailModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="bg-[#132238] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-300 block">
                  Envío vía Resend · {tipo === 'recogidas' ? 'Mensaje 1: Recogidas' : 'Mensaje 2: Zarpes'}
                </span>
                <h3 className="text-base font-bold mt-0.5">
                  Enviar Programación a {activeClienteNombre}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                disabled={sendingEmail}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-gray-200 block mb-1">
                  Asunto del Correo
                </label>
                <input
                  type="text"
                  value={emailAsunto}
                  onChange={e => setEmailAsunto(e.target.value)}
                  className="enterprise-input w-full text-xs font-semibold"
                />
              </div>

              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-gray-200 block">
                  Destinatarios ({emailDestinatarios.length})
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={emailNuevoDest}
                    onChange={e => setEmailNuevoDest(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddEmailDest();
                      }
                    }}
                    placeholder="Agregar correo (ej. coordinador@acciona.cl)"
                    className="enterprise-input flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddEmailDest}
                    className="px-3 py-1.5 rounded bg-teal-600 hover:bg-teal-700 text-white font-bold cursor-pointer"
                  >
                    + Agregar
                  </button>
                </div>

                {emailDestinatarios.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {emailDestinatarios.map(dest => (
                      <span
                        key={dest}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 font-medium"
                      >
                        <span>{dest}</span>
                        <button
                          type="button"
                          onClick={() => setEmailDestinatarios(prev => prev.filter(x => x !== dest))}
                          className="text-teal-600 hover:text-red-500 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-600 font-semibold">
                    Agrega al menos un correo destinatario (también puedes guardarlos fijos en Clientes y Tarifas).
                  </p>
                )}
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-gray-200 block mb-1">
                  Observación adicional (opcional)
                </label>
                <input
                  type="text"
                  value={emailNotaExtra}
                  onChange={e => setEmailNotaExtra(e.target.value)}
                  placeholder="Ej. Confirmar salidas pendientes antes de las 12:00 hrs"
                  className="enterprise-input w-full text-xs"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38] cursor-pointer">
                <input
                  type="checkbox"
                  checked={emailAutoPublish}
                  onChange={e => setEmailAutoPublish(e.target.checked)}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-bold text-slate-800 dark:text-white">
                    Guardar y publicar en el Portal Cliente antes de enviar
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Garantiza que el correo y el Portal del Cliente muestren exactamente los mismos horarios.
                  </div>
                </div>
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                disabled={sendingEmail}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmSendEmail}
                disabled={sendingEmail || emailDestinatarios.length === 0}
                className="px-5 py-2 rounded-lg bg-[#132238] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                {sendingEmail ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Enviando...</span>
                  </>
                ) : (
                  <>
                    <Mail className="w-4 h-4 text-teal-300" />
                    <span>Enviar Correo Ahora</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Corporativo de Confirmación: Reemplazar Borrador */}
      {showConfirmRegenerateModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="h-1.5 w-full flex">
              <div className="w-2/5 bg-[#B91C1C]" />
              <div className="w-3/5 bg-[#103778]" />
            </div>
            <div className="px-5 py-4 bg-[#0F274A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-teal-300 shrink-0" />
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                    Neira Transportes · Programación Diaria
                  </span>
                  <h3 className="text-sm font-extrabold">Reemplazar borrador actual</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmRegenerateModal(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                Ya existen bloques cargados en el editor para el{' '}
                <strong className="text-slate-900 dark:text-white">{fecha.split('-').reverse().join('/')}</strong>.
              </p>
              <p>
                ¿Deseas generar una nueva propuesta automática desde el rol de turnos? Los cambios en pantalla que no hayas guardado serán reemplazados.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfirmRegenerateModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#212A38] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeGenerateProposal}
                className="px-4 py-2 rounded-lg bg-[#0F274A] hover:bg-[#103778] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-teal-300" />
                <span>Sí, generar propuesta</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
