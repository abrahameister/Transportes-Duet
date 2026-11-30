
import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import type { ViajeOperativa, ConductorWFM, FuncionarioB2B, DemandaTurnoB2B } from '../../types';
import { MapPin, Download, UploadCloud, Search, Eye, X, Plus, Home, Users, Calendar, BarChart3, FileSpreadsheet, Headphones, Phone, Mail, ShieldCheck, Truck, User, Building2, Loader2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { DailyScheduleBoard } from '../common/DailyScheduleBoard';
import { AccionaRosterImporterModal } from '../common/AccionaRosterImporterModal';
import type { BoardType, DailyScheduleBoardData } from '../../lib/scheduleBoardUtils';

const SUGGERENCIAS_MAPS_BIOBIO = [
  'Aeropuerto Carriel Sur, Talcahuano',
  'Hotel Holiday Inn Express Concepción (Aeropuerto)',
  'Hotel Diego de Almagro Lomas Verdes, Concepción',
  'Hotel Radisson Blu Concepción',
  'Compañía Siderúrgica Huachipato CAP, Talcahuano',
  'Celulosa y Forestal Arauco Planta Horcones, Arauco',
  'Plaza Independencia 400, Concepción Centro',
  'Barrio Universitario UdeC, Chacubuco, Concepción',
  'Parque Industrial Escuadrón, Coronel',
  'Planta Cementos Bío Bío, Talcahuano',
  'Clínica Sanatorio Alemán, Pedro de Valdivia, Concepción',
  'Puerto Lirquén, Recinto Portuario s/n, Penco',
  'Planta ENAP Refinería Bío Bío, Hualpén',
  'Av. Chacabuco 1400, Depto 504, Concepción',
  'San Pedro del Valle 120, San Pedro de la Paz'
];


export const ClientPortalB2B: React.FC = () => {
  const { clientes = [], viajesB2B = [], crearViaje, conductores = [], activeClienteB2BId } = useApp() || {};
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileTurnosInputRef = useRef<HTMLInputElement>(null);

  // Aislamiento de datos por ID (Enterprise)
  const activeClient = clientes.find(c => c.id === activeClienteB2BId) || clientes[0];
  
  const [b2bStats, setB2bStats] = useState({
    total_viajes_mes: 0,
    viajes_completados_mes: 0,
    pasajeros_movilizados: 0,
    no_shows: 0
  });

  React.useEffect(() => {
    const fetchKPIs = async () => {
      const activeId = activeClient?.id;
      if (!activeId) return;

      let { data, error } = await supabase.rpc('get_b2b_kpis');
      if (error) {
        // Fallback admin
        const res = await supabase.rpc('get_admin_b2b_kpis', { p_cliente_id: activeId });
        data = res.data;
        error = res.error;
      }
      if (data && !error) {
        setB2bStats(data);
      }
    };
    fetchKPIs();
    const interval = setInterval(fetchKPIs, 30000);
    return () => clearInterval(interval);
  }, [activeClient?.id]);

  // Las 8 Vistas Habilitadas
  const [currentView, setCurrentView] = useState<'programacion' | 'inicio' | 'funcionarios' | 'horarios' | 'reserva' | 'servicios' | 'kpis' | 'reportes' | 'soporte'>('programacion');

  // Estado del Tablero Diario (Recogidas / Zarpes publicados por Neira Transportes)
  const [boardFecha, setBoardFecha] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [boardTipo, setBoardTipo] = useState<BoardType>('recogidas');
  const [boardData, setBoardData] = useState<DailyScheduleBoardData | null>(null);
  const [boardLoading, setBoardLoading] = useState<boolean>(false);
  const [showAccionaImporter, setShowAccionaImporter] = useState<boolean>(false);

  const fetchPublishedBoard = React.useCallback(async () => {
    if (!activeClient?.id) return;
    setBoardLoading(true);
    try {
      const { data, error } = await supabase.rpc('get_daily_schedule_board', {
        p_cliente_id: activeClient.id,
        p_fecha: boardFecha,
        p_tipo: boardTipo
      });
      if (!error && data) {
        setBoardData(data as DailyScheduleBoardData);
      } else {
        setBoardData(null);
      }
    } catch {
      setBoardData(null);
    } finally {
      setBoardLoading(false);
    }
  }, [activeClient?.id, boardFecha, boardTipo]);

  React.useEffect(() => {
    if (currentView === 'programacion') {
      fetchPublishedBoard();
    }
  }, [currentView, fetchPublishedBoard]);

  // Estado Nómina Funcionarios
  const [funcionarios, setFuncionarios] = useState<any[]>([]);
  const [searchFuncionario, setSearchFuncionario] = useState('');
  const [showFuncionarioModal, setShowFuncionarioModal] = useState(false);

  const [newNombre, setNewNombre] = useState('');
  const [newRut, setNewRut] = useState('');
  const [newCentroCosto, setNewCentroCosto] = useState('Urgencias');
  const [newPreferenciaTurno, setNewPreferenciaTurno] = useState('Turno Diurno');
  const [newDireccion, setNewDireccion] = useState('');
  const [newComuna, setNewComuna] = useState('Concepción');
  const [newTelefono, setNewTelefono] = useState('+56 9 ');
  const [newEmail, setNewEmail] = useState('');
  const [newArea, setNewArea] = useState('Operaciones');

  const [turnos, setTurnos] = useState<any[]>([]);
  
  React.useEffect(() => {
    if (activeClient?.id && activeClient.id !== 'client-gen') {
      supabase.from('pasajeros').select('*').eq('cliente_corporativo_id', activeClient.id).then(({data}) => {
        if(data) setFuncionarios(data);
      });
      supabase.from('turnos_pasajeros').select('*, pasajero:pasajero_id(nombre_completo, rut)').eq('cliente_corporativo_id', activeClient.id).order('fecha', {ascending: false}).then(({data}) => {
        if(data) setTurnos(data);
      });
      supabase.from('tickets_soporte').select('*').eq('cliente_corporativo_id', activeClient.id).order('created_at', {ascending: false}).then(({data}) => {
        if(data) setTickets(data);
      });
    }
  }, [activeClient?.id]);

  // Reserva Manual (Excepciones y Servicios Especiales)
  const [reservaTipo, setReservaTipo] = useState<string>('Hacia el Aeropuerto (Salida de Vuelo)');
  const [reservaPasajero, setReservaPasajero] = useState('');
  const [reservaTelefono, setReservaTelefono] = useState('+56 9 ');
  const [reservaFecha, setReservaFecha] = useState(new Date().toISOString().split('T')[0]);
  const [reservaHora, setReservaHora] = useState('22:00');
  const [reservaCentroCosto, setReservaCentroCosto] = useState('General / Sin Asignar');
  const [reservaOrigen, setReservaOrigen] = useState('');
  const [reservaDestino, setReservaDestino] = useState('Aeropuerto Carriel Sur, Talcahuano');
  const [showOrigenSug, setShowOrigenSug] = useState(false);
  const [showDestinoSug, setShowDestinoSug] = useState(false);

  // Cambio dinámico de tipo de servicio con lógica aeroportuaria
  const handleTipoServicioChange = (tipo: string) => {
    setReservaTipo(tipo);
    if (tipo.startsWith('Hacia el Aeropuerto')) {
      setReservaDestino('Aeropuerto Carriel Sur, Talcahuano');
      if (reservaOrigen === 'Aeropuerto Carriel Sur, Talcahuano') {
        setReservaOrigen('');
      }
    } else if (tipo.startsWith('Desde el Aeropuerto')) {
      setReservaOrigen('Aeropuerto Carriel Sur, Talcahuano');
      if (reservaDestino === 'Aeropuerto Carriel Sur, Talcahuano') {
        setReservaDestino('');
      }
    }
  };

  // Autocompletado inteligente de colaborador desde la nómina
  const handlePasajeroChange = (nombre: string) => {
    setReservaPasajero(nombre);
    const encontrado = funcionarios.find(f => (f.nombre_completo || '').toLowerCase().trim() === nombre.toLowerCase().trim());
    if (encontrado) {
      if (encontrado.telefono) setReservaTelefono(encontrado.telefono);
      if (encontrado.direccion_defecto) {
        if (reservaTipo.startsWith('Hacia el Aeropuerto')) {
          setReservaOrigen(encontrado.direccion_defecto);
        } else if (reservaTipo.startsWith('Desde el Aeropuerto')) {
          setReservaDestino(encontrado.direccion_defecto);
        }
      }
    }
  };

  // Tickets Soporte
  const [tickets, setTickets] = useState<any[]>([]);
  const [newTicketAsunto, setNewTicketAsunto] = useState('');
  const [newTicketDesc, setNewTicketDesc] = useState('');

  // Notificaciones y Modales de Rastreo
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [selectedViajeGps, setSelectedViajeGps] = useState<ViajeOperativa | null>(null);

  // Filtrado de Funcionarios
  const filteredFuncionarios = funcionarios.filter(f =>
    (f.nombre_completo || '').toLowerCase().includes(searchFuncionario.toLowerCase()) ||
    (f.rut || '').toLowerCase().includes(searchFuncionario.toLowerCase()) ||
    (f.direccion_defecto || '').toLowerCase().includes(searchFuncionario.toLowerCase())
  );

  // Guardar Nuevo Funcionario
  const handleSaveFuncionario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNombre || !newRut || !newDireccion) {
      setActionMsg('⚠️ Faltan campos obligatorios.');
      setTimeout(() => setActionMsg(null), 4500);
      return;
    }

    try {
      const { data, error } = await supabase.from('pasajeros').insert({
        cliente_corporativo_id: activeClient?.id,
        nombre_completo: newNombre,
        rut: newRut,
        telefono: newTelefono,
        email: newEmail,
        direccion_defecto: newDireccion,
        estado: 'activo'
      }).select().single();
      
      if (error) throw error;
      setFuncionarios([data, ...funcionarios]);
      setShowFuncionarioModal(false);
      setActionMsg(`✓ ¡Funcionario "${newNombre}" registrado!`);
      setNewNombre(''); setNewRut(''); setNewDireccion(''); setNewTelefono('+56 9 ');
    } catch (err: any) {
      setActionMsg('⚠️ Error: ' + err.message);
    }
    setTimeout(() => setActionMsg(null), 6000);
  };

  // Descarga Plantilla Funcionarios Excel
  const handleDownloadExcelNomina = () => {
    const ws = XLSX.utils.json_to_sheet([
      { rut: "11111111-1", nombre: "Ejemplo Pasajero", direccion: "Av Siempre Viva 123", fecha: "2026-10-15", hora_entrada: "08:00", hora_salida: "18:00", sede_id: "s0000000-0000-0000-0000-000000000000" }
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Turnos");
    XLSX.writeFile(wb, "Plantilla_Turnos.xlsx");
    setActionMsg('✓ Plantilla Excel (.XLS) de Nómina descargada. Rellene y suba con columnas ordenadas y sin enredos de comas.');
    setTimeout(() => setActionMsg(null), 5000);
  };

  const handleUploadExcelNomina = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setActionMsg('Procesando archivo...');
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data);
      const json = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
      
      if (json.length > 0) {
        const newPasajeros = json.map((row: any) => ({
          cliente_corporativo_id: activeClient?.id,
          nombre_completo: row.nombre || row.nombre_completo || 'Sin Nombre',
          rut: row.rut || `RUT-${Date.now().toString().slice(-6)}`,
          direccion_defecto: row.direccion || row.direccion_recogida || 'Sin Dirección',
          estado: 'activo'
        }));

        const { error } = await supabase.from('pasajeros').insert(newPasajeros);
        if (error) throw error;

        // Refresh list
        const { data: dbData } = await supabase.from('pasajeros').select('*').eq('cliente_corporativo_id', activeClient?.id);
        if (dbData) setFuncionarios(dbData);

        setActionMsg(`✓ ¡Archivo Excel "${file.name}" importado exitosamente! Se añadieron ${json.length} colaboradores.`);
      } else {
        setActionMsg('El archivo Excel está vacío o no tiene el formato correcto.');
      }
    } catch (err: any) {
      setActionMsg(`⚠️ Error importando: ${err.message}`);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Crear Reserva Manual Excepcional
  const handleCrearReservaManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservaPasajero || !reservaOrigen || !reservaDestino) {
      setActionMsg('⚠️ Indique el pasajero, punto de recogida y lugar de destino.');
      setTimeout(() => setActionMsg(null), 4500);
      return;
    }

    setActionMsg('Procesando solicitud...');

    const newViaje: Partial<ViajeOperativa> = {
      clienteCorporativoId: activeClient?.id,
      clienteNombre: activeClient?.nombreCorporativo || 'Corporativo B2B Chile',
      pasajeroNombre: `${reservaPasajero} [${reservaTipo}]`,
      pasajeroTelefono: reservaTelefono,
      origenDireccion: reservaOrigen,
      destinoDireccion: reservaDestino,
      fechaProgramada: `${reservaFecha} ${reservaHora}`,
      estado: 'solicitado', // Changed from asignado to reflect real DB state
      montoEstimado: 22000
    };

    try {
      await crearViaje(newViaje);
      setActionMsg('✓ Solicitud de traslado enviada exitosamente a la central de operaciones.');
      setReservaPasajero('');
      if (reservaTipo.startsWith('Hacia el Aeropuerto')) {
        setReservaOrigen('');
        setReservaDestino('Aeropuerto Carriel Sur, Talcahuano');
      } else if (reservaTipo.startsWith('Desde el Aeropuerto')) {
        setReservaOrigen('Aeropuerto Carriel Sur, Talcahuano');
        setReservaDestino('');
      } else {
        setReservaOrigen('');
        setReservaDestino('');
      }
    } catch (err: any) {
      setActionMsg('⚠️ Error: ' + err.message);
    }
    setTimeout(() => setActionMsg(null), 6500);
  };

  // Descargar Reportes Reales en Excel
  const handleDownloadReporteExcel = (title: 'Historial_Servicios' | 'Nomina_Ausentismo' | 'Auditoria_SLA') => {
    let dataToExport: any[] = [];
    let sheetName = "Reporte";
    let fileName = `${title}_${new Date().toISOString().split('T')[0]}.xlsx`;

    if (title === 'Historial_Servicios') {
      sheetName = "Viajes";
      dataToExport = viajesB2B.map(v => ({
        "ID Viaje": v.id.substring(0, 8),
        "Fecha Programada": v.fechaProgramada || 'Inmediato',
        "Pasajero": v.pasajeroNombre,
        "Teléfono": v.pasajeroTelefono,
        "Origen": v.origenDireccion,
        "Destino": v.destinoDireccion,
        "Conductor": v.conductorNombre || 'Por Asignar',
        "Patente": v.vehiculoPlaca || 'Por Asignar',
        "Estado": v.estado,
        "Costo Estimado (CLP)": v.montoEstimado || 0
      }));
    } else if (title === 'Nomina_Ausentismo') {
      sheetName = "Asistencia";
      dataToExport = turnos.map(t => ({
        "ID Turno": t.id.substring(0, 8),
        "Fecha": t.fecha,
        "Hora Entrada": t.hora_entrada || 'N/A',
        "Hora Salida": t.hora_salida || 'N/A',
        "Pasajero": t.pasajero?.nombre_completo || 'Desconocido',
        "RUT": t.pasajero?.rut || 'Sin RUT',
        "Presente (No-Show)": t.presente === false ? 'No Show' : (t.presente === true ? 'Presente' : 'Pendiente')
      }));
    } else if (title === 'Auditoria_SLA') {
      sheetName = "SLA Operativo";
      dataToExport = viajesB2B.map(v => {
        let cumplimiento = 'Pendiente';
        if (v.estado === 'completado') cumplimiento = 'Cumple SLA (A Tiempo)';
        if (v.estado === 'no_show') cumplimiento = 'Fallo Pasajero (No-Show)';
        if (v.estado === 'cancelado') cumplimiento = 'Cancelado';
        
        return {
          "ID Viaje": v.id.substring(0, 8),
          "Fecha Programada": v.fechaProgramada || 'Inmediato',
          "Pasajero": v.pasajeroNombre,
          "Estado Actual": v.estado,
          "Hora Despacho": v.timestampDespacho || 'N/A',
          "Evaluación SLA": cumplimiento
        };
      });
    }

    if (dataToExport.length === 0) {
      setActionMsg(`⚠️ No hay datos disponibles para generar el reporte de ${title}.`);
      setTimeout(() => setActionMsg(null), 5000);
      return;
    }

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, fileName);
    setActionMsg(`✓ Reporte Excel "${fileName}" generado y descargado para auditoría corporativa.`);
    setTimeout(() => setActionMsg(null), 5000);
  };

  const getConductorInfo = (viaje: ViajeOperativa): ConductorWFM | undefined => {
    return conductores.find(c => c.id === viaje.conductorId || c.nombreCompleto === viaje.conductorNombre) || conductores[0];
  };

  const kpiData = React.useMemo(() => {
    // 1. SLA Puntualidad (basado en estados completados vs total)
    const totalViajes = viajesB2B.length || 1; // evitar / 0
    const despachadosOTerminados = viajesB2B.filter(v => ['despachado', 'en_camino', 'en_ruta', 'completado', 'finalizado'].includes(v.estado)).length;
    const sla = viajesB2B.length === 0 ? 100 : ((despachadosOTerminados / totalViajes) * 100).toFixed(1);

    // 2. Tasa de Ausentismo (basado en turnos donde presente es false)
    const totalTurnos = turnos.length || 1;
    const totalNoShows = turnos.filter(t => t.presente === false).length;
    const ausentismo = turnos.length === 0 ? 0 : ((totalNoShows / totalTurnos) * 100).toFixed(1);

    // 3. Evolución Cumplimiento Servicios
    const cancelados = viajesB2B.filter(v => v.estado === 'cancelado').length;
    const viajesEfectivos = viajesB2B.length - cancelados;
    const cumplimientoServicios = viajesB2B.length === 0 ? 100 : ((viajesEfectivos / totalViajes) * 100).toFixed(1);

    // 4. Consumo por Centro de Costo (agrupando montos de viajesB2B por origen o un criterio)
    const ccs = viajesB2B.reduce((acc, v) => {
      let cc = 'Gerencia, Supervisión y Administración';
      const origen = (v.origenDireccion || '').toLowerCase();
      if (origen.includes('urgencia') || origen.includes('clínica') || origen.includes('sanatorio')) {
        cc = 'Urgencias Médicas y Operativos';
      } else if (origen.includes('aeropuerto') || origen.includes('planta') || origen.includes('celulosa') || origen.includes('siderúrgica')) {
        cc = 'Operaciones y Relevo Planta';
      }
      if (!acc[cc]) acc[cc] = 0;
      acc[cc] += Number(v.montoEstimado) || 0;
      return acc;
    }, {} as Record<string, number>);

    const totalCosto = Object.values(ccs).reduce((a, b) => a + b, 0) || 1;
    
    const colors = {
      'Urgencias Médicas y Operativos': { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500' },
      'Operaciones y Relevo Planta': { text: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500' },
      'Gerencia, Supervisión y Administración': { text: 'text-indigo-500 dark:text-indigo-400', bg: 'bg-indigo-500' }
    };

    const costosList = Object.entries(ccs)
      .filter(([_, amount]) => amount > 0)
      .map(([name, amount]) => ({
        name,
        amount,
        percent: ((amount / totalCosto) * 100).toFixed(1),
        colorClass: colors[name as keyof typeof colors]?.text || 'text-slate-600',
        bgClass: colors[name as keyof typeof colors]?.bg || 'bg-slate-500'
      }))
      .sort((a, b) => b.amount - a.amount);

    const movilesEnRuta = viajesB2B.filter(v => ['despachado', 'en_camino', 'en_ruta'].includes(v.estado)).length;

    return {
      sla,
      ausentismo,
      totalNoShows,
      cumplimientoServicios,
      viajesEfectivos,
      totalViajes: viajesB2B.length,
      costosList,
      movilesEnRuta
    };
  }, [viajesB2B, turnos]);


  const navItems = [
    { id: 'programacion', label: 'Programación del Día', icon: Calendar, color: 'text-teal-500' },
    { id: 'inicio', label: 'Inicio', icon: Home, color: 'text-blue-500' },
    { id: 'funcionarios', label: `Colaboradores (${funcionarios.length})`, icon: Users, color: 'text-emerald-500' },
    { id: 'horarios', label: 'Turnos y Horarios', icon: Calendar, color: 'text-amber-500' },
    { id: 'reserva', label: 'Solicitar Viaje', icon: Plus, color: 'text-indigo-500' },
    { id: 'servicios', label: `Viajes en Vivo (${viajesB2B.length})`, icon: Truck, color: 'text-purple-500' },
    { id: 'kpis', label: 'Puntualidad e Indicadores', icon: BarChart3, color: 'text-blue-400' },
    { id: 'reportes', label: 'Reportes', icon: FileSpreadsheet, color: 'text-emerald-400' },
    { id: 'soporte', label: 'Ayuda y Contacto', icon: Headphones, color: 'text-rose-500' },
  ] as const;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* NOTIFICACIONES O ALERTAS DE ACCIÓN EN VIVO */}
      {actionMsg && (
        <div className="bg-blue-50 dark:bg-blue-950/70 border border-blue-400 dark:border-blue-700 p-4 rounded-lg shadow-sm flex items-center justify-between animate-in fade-in duration-200">
          <div className="flex items-center space-x-2.5 text-xs sm:text-sm font-semibold text-blue-900 dark:text-blue-200">
            <span>{actionMsg}</span>
          </div>
          <button onClick={() => setActionMsg(null)} className="text-blue-500 hover:text-blue-800 dark:hover:text-white text-xs font-bold">✕</button>
        </div>
      )}

      {/* HEADER CLIENTE B2B */}
      <div className="enterprise-card bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-[#212A38] flex items-center justify-center p-1 shadow-2xs shrink-0">
              <img src="/Neira_Logo.png" alt="Neira Transportes" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tracking-wider uppercase border border-slate-300 dark:border-[#303B4E]">
                  Portal Corporativo de Transporte
                </span>
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Servicio Activo
                </span>
              </div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-1">
                Portal de Clientes
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Supervisión de traslados, nómina de colaboradores, turnos y servicios en tiempo real.
              </p>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-[#0D1117] p-3 rounded-lg border border-slate-200 dark:border-[#212A38] shrink-0 md:min-w-[280px]">
            <label className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 flex items-center gap-1.5 mb-1">
              <Building2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>Empresa Contratante:</span>
            </label>
            <div className="w-full text-sm font-bold bg-white dark:bg-[#161D27] text-slate-900 dark:text-white border border-slate-300 dark:border-[#303B4E] py-1.5 px-3 rounded-md">
              {activeClient?.nombreCorporativo || 'Corporativo B2B'}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>RUT: <strong className="font-mono text-slate-700 dark:text-gray-300">{activeClient?.rutIdentificador || '96.536.000-5'}</strong></span>
              <span>Tarifa Base: <strong className="font-mono text-emerald-600 dark:text-emerald-400">$ {activeClient?.tarifario?.tarifaMinima || '18.500'} CLP</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* NAVEGACIÓN ENTERPRISE: LAS 8 VISTAS HABILITADAS POR EL TRANSPORTISTA */}
      <div className="border-b border-slate-200 dark:border-[#212A38] flex space-x-2 sm:space-x-5 overflow-x-auto text-xs font-bold text-slate-600 dark:text-slate-400 no-scrollbar pb-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isSelected = currentView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setCurrentView(item.id as any)}
              className={`pb-2.5 px-2.5 flex items-center space-x-1.5 border-b-2 transition-colors shrink-0 cursor-pointer ${
                isSelected ? 'border-[#0F172A] dark:border-white text-slate-900 dark:text-white font-black' : 'border-transparent hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${item.color}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* VISTA 0: PROGRAMACIÓN DEL DÍA (RECOGIDAS Y ZARPES PUBLICADOS) */}
      {currentView === 'programacion' && (
        <div className="space-y-4">
          <div className="enterprise-card p-4 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0D1117] p-1 border border-slate-200 dark:border-[#212A38]">
                <button
                  type="button"
                  onClick={() => setBoardTipo('recogidas')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                    boardTipo === 'recogidas'
                      ? 'bg-[#132238] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Recogidas (Ingresos)
                </button>
                <button
                  type="button"
                  onClick={() => setBoardTipo('zarpes')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                    boardTipo === 'zarpes'
                      ? 'bg-[#132238] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Zarpes (Salidas)
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Fecha:</span>
                <input
                  type="date"
                  value={boardFecha}
                  onChange={e => setBoardFecha(e.target.value)}
                  className="enterprise-input py-1.5 text-xs font-mono font-bold"
                />
              </div>
            </div>

            {Boolean(activeClient?.permiteCargaRolB2b ?? activeClient?.permite_carga_rol_b2b) && (
              <button
                type="button"
                onClick={() => setShowAccionaImporter(true)}
                className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Subir Rol Excel</span>
              </button>
            )}
          </div>

          {boardLoading ? (
            <div className="enterprise-card p-12 text-center text-slate-500 flex flex-col items-center gap-2">
              <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
              <span className="text-xs font-semibold">Cargando programación publicada...</span>
            </div>
          ) : (
            <DailyScheduleBoard
              data={
                boardData || {
                  cliente_id: activeClient?.id || '',
                  cliente_nombre: activeClient?.nombreCorporativo || '',
                  emails_notificacion: [],
                  sede_nombre: 'Aeropuerto de Concepción',
                  fecha: boardFecha,
                  tipo: boardTipo,
                  publicado_cliente: false,
                  viajes: []
                }
              }
            />
          )}

          {showAccionaImporter && activeClient?.id && (
            <AccionaRosterImporterModal
              clienteId={activeClient.id}
              clienteNombre={activeClient.nombreCorporativo || 'Empresa'}
              onClose={() => setShowAccionaImporter(false)}
              onImported={res => {
                setShowAccionaImporter(false);
                setActionMsg(
                  `✓ Rol importado correctamente (${res.turnos_creados} turnos nuevos, ${res.turnos_actualizados} actualizados). Neira Transportes coordinará los móviles.`
                );
                setTimeout(() => setActionMsg(null), 6500);
                fetchPublishedBoard();
              }}
            />
          )}
        </div>
      )}

      {/* VISTA 1: INICIO (DASHBOARD) */}
      {currentView === 'inicio' && (
        <div className="space-y-6">
          {/* Tarjetas KPI de Comando */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="enterprise-card p-5 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Total Viajes (Mes)</div>
                <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1.5">{b2bStats.total_viajes_mes}</div>
              </div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                Viajes programados / cursados
              </div>
            </div>
            <div className="enterprise-card p-5 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Viajes Completados (Mes)</div>
                <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1.5">{b2bStats.viajes_completados_mes}</div>
              </div>
              <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                Finalizados con éxito
              </div>
            </div>
            <div className="enterprise-card p-5 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Pasajeros Movilizados</div>
                <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1.5">{b2bStats.pasajeros_movilizados}</div>
              </div>
              <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                Pasajeros abordados
              </div>
            </div>
            <div className="enterprise-card p-5 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Ausentismo (No Shows)</div>
                <div className="text-2xl font-bold font-mono text-red-600 dark:text-red-400 mt-1.5">{b2bStats.no_shows}</div>
              </div>
              <div className="text-[11px] font-semibold text-red-600 dark:text-red-400 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between">
                <span>Pasajeros no presentados</span>
              </div>
            </div>
          </div>

          {/* Accesos Rápidos y Estado en Vivo */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center">
                <Truck className="w-4 h-4 mr-2 text-blue-500" />
                <span>Estado de Flota en Ruta — Gran Concepción y Rutas Aeropuerto</span>
              </h3>
              <div className="bg-slate-50 dark:bg-[#0D1117] p-4 rounded-lg border border-slate-200 dark:border-[#212A38] space-y-3 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span className="text-slate-700 dark:text-gray-200">Móviles Operando para {activeClient?.nombreCorporativo}:</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold font-mono">{kpiData.movilesEnRuta} Móviles en Ruta</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed text-[11px]">
                  La central operativa de <strong>{'Neira Transportes'}</strong> monitorea en tiempo real vía GPS todos los móviles asignados al turno diurno y nocturno. Las rutas hacia Aeropuerto Carriel Sur, sedes corporativas y plantas operan con normalidad.
                </p>
              </div>

              {/* Accesos Rápidos de Acción */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                <button onClick={() => setCurrentView('funcionarios')} className="p-3 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 dark:hover:bg-[#212A38] text-center transition-colors font-semibold text-xs text-slate-800 dark:text-gray-200 cursor-pointer">
                  <Users className="w-5 h-5 mx-auto mb-1.5 text-emerald-500" />
                  <span>+ Funcionario</span>
                </button>
                <button onClick={() => setCurrentView('reserva')} className="p-3 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 dark:hover:bg-[#212A38] text-center transition-colors font-semibold text-xs text-slate-800 dark:text-gray-200 cursor-pointer">
                  <Plus className="w-5 h-5 mx-auto mb-1.5 text-indigo-500" />
                  <span>Solicitar Viaje</span>
                </button>
                <button onClick={() => setCurrentView('horarios')} className="p-3 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 dark:hover:bg-[#212A38] text-center transition-colors font-semibold text-xs text-slate-800 dark:text-gray-200 cursor-pointer">
                  <Calendar className="w-5 h-5 mx-auto mb-1.5 text-amber-500" />
                  <span>Cargar Horario</span>
                </button>
                <button onClick={() => setCurrentView('soporte')} className="p-3 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 dark:hover:bg-[#212A38] text-center transition-colors font-semibold text-xs text-slate-800 dark:text-gray-200 cursor-pointer">
                  <Headphones className="w-5 h-5 mx-auto mb-1.5 text-rose-500" />
                  <span>Mesa de Ayuda</span>
                </button>
              </div>
            </div>

            <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center">
                <ShieldCheck className="w-4 h-4 mr-2 text-emerald-500" />
                <span>Resumen de la Cuenta</span>
              </h3>
              <div className="space-y-3 text-xs">
                <div className="flex justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">RUT Contratante:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-gray-200">{activeClient?.rutIdentificador || '96.536.000-5'}</span>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Ejecutivo Asignado:</span>
                  <span className="font-bold text-slate-800 dark:text-gray-200">Central de Operaciones (Neira Transportes)</span>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Emergencia 24/7:</span>
                  <span className="font-mono text-blue-600 dark:text-blue-400 font-bold">+56 41 224 8899</span>
                </div>
                <div className="pt-2">
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase block">Servicio Activo</span>
                  <p className="text-[11px] text-slate-400 mt-1">Servicio habilitado con prioridad operativa para traslados de personal y ejecutivos.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VISTA 2: FUNCIONARIOS (NÓMINA DE PERSONAL) */}
      {currentView === 'funcionarios' && (
        <div className="space-y-4">
          <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-[#212A38] pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center">
                  <Users className="w-5 h-5 mr-2 text-emerald-500" />
                  <span>Nómina de Colaboradores</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Administre a sus colaboradores y sus direcciones de recogida habituales.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 text-slate-700 dark:text-gray-200 text-xs font-semibold flex items-center shadow-xs cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5 mr-1.5 text-blue-500" />
                  <span>Importar Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExcelNomina}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 text-slate-700 dark:text-gray-200 text-xs font-semibold flex items-center shadow-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5 text-emerald-500" />
                  <span>Descargar Plantilla Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFuncionarioModal(true)}
                  className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold shadow-md transition-all flex items-center cursor-pointer"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  <span>Registrar Colaborador</span>
                </button>
                <input type="file" ref={fileInputRef} accept=".xls,.xlsx,.csv" onChange={handleUploadExcelNomina} className="hidden" />
              </div>
            </div>

            {/* Buscador de Funcionarios */}
            <div className="flex items-center space-x-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchFuncionario}
                  onChange={(e) => setSearchFuncionario(e.target.value)}
                  placeholder="Buscar por nombre, RUT o comuna..."
                  className="enterprise-input w-full text-xs pl-10 py-2"
                />
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Mostrando {filteredFuncionarios.length} de {funcionarios.length} colaboradores</span>
            </div>

            {/* Tabla de Colaboradores */}
            <div className="overflow-x-auto border border-slate-200 dark:border-[#212A38] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#0D1117] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200 dark:border-[#212A38]">
                  <tr>
                    <th className="py-3 px-4">COLABORADOR / RUT</th>
                    <th className="py-3 px-4">DIRECCIÓN (PUNTO RECOGIDA)</th>
                    <th className="py-3 px-4">CONTACTO</th>
                    <th className="py-3 px-4 text-center">ESTADO</th>
                    <th className="py-3 px-4 text-center">FECHA REGISTRO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#212A38]">
                  {filteredFuncionarios.length === 0 ? (
                    <tr><td colSpan={5} className="py-8 text-center text-slate-400">No se encontraron funcionarios registrados.</td></tr>
                  ) : (
                    filteredFuncionarios.map((f) => (
                      <tr key={f.id} className="hover:bg-slate-50/50 dark:hover:bg-[#1C2533]/40">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">{f.nombre_completo}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">{f.rut}</div>
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-700 dark:text-gray-300">
                          {f.direccion_defecto || 'Sin Dirección'}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">{f.telefono || 'Sin Teléfono'}</div>
                          <div className="text-[11px] text-slate-500">{f.email || ''}</div>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${f.estado === 'activo' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {f.estado || 'activo'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center text-[11px] text-slate-500">
                          {f.created_at ? new Date(f.created_at).toLocaleDateString() : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VISTA 3: CARGA DE HORARIOS (PLANIFICACIÓN DE TURNOS) */}
      {currentView === 'horarios' && (
        <div className="space-y-6">
          <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-[#212A38] pb-4">
              <div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-sm bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 uppercase">
                  Conexión Directa Operativa
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  Carga de Turnos de Personal
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Cargue la programación de turnos de su personal para coordinar automáticamente los servicios de transporte.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const { data: sedesList } = await supabase
                        .from('sedes')
                        .select('nombre, direccion')
                        .eq('cliente_corporativo_id', activeClient?.id);

                      const sedeNombreDefault = sedesList?.[0]?.nombre || 'Planta Principal';

                      const plantillaData = [
                        {
                          "RUT": "16482110-3",
                          "Nombre Completo": "Gonzalo Sepúlveda Maza",
                          "Teléfono": "+56 9 8111 2233",
                          "Dirección Recogida": "Av. Los Carrera 1230, Concepción",
                          "Fecha (DD-MM-AAAA)": "15-10-2026",
                          "Hora Entrada (HH:MM)": "08:00",
                          "Hora Salida (HH:MM)": "18:00",
                          "Sede Destino": sedeNombreDefault
                        },
                        {
                          "RUT": "18942331-K",
                          "Nombre Completo": "Andrea Morales Valenzuela",
                          "Teléfono": "+56 9 9222 3344",
                          "Dirección Recogida": "San Martín 450, Talcahuano",
                          "Fecha (DD-MM-AAAA)": "15-10-2026",
                          "Hora Entrada (HH:MM)": "08:00",
                          "Hora Salida (HH:MM)": "18:00",
                          "Sede Destino": sedeNombreDefault
                        }
                      ];

                      const ws = XLSX.utils.json_to_sheet(plantillaData);
                      const wb = XLSX.utils.book_new();
                      XLSX.utils.book_append_sheet(wb, ws, "Nómina_Turnos");

                      if (sedesList && sedesList.length > 0) {
                        const wsSedes = XLSX.utils.json_to_sheet(sedesList.map(s => ({
                          "Sede Autorizada": s.nombre,
                          "Dirección Oficial": s.direccion
                        })));
                        XLSX.utils.book_append_sheet(wb, wsSedes, "Sedes_Autorizadas");
                      }

                      const cleanClientName = (activeClient?.nombre_corporativo || 'Cliente_B2B').replace(/[^a-zA-Z0-9]/g, '_');
                      XLSX.writeFile(wb, `Plantilla_Turnos_${cleanClientName}.xlsx`);
                      setActionMsg('✓ Plantilla oficial generada con las sedes corporativas de su empresa.');
                    } catch (err: any) {
                      console.error(err);
                      setActionMsg('⚠️ Error generando plantilla Excel: ' + err.message);
                    }
                    setTimeout(() => setActionMsg(null), 6500);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-blue-400 text-xs font-bold transition-all flex items-center space-x-1.5 shadow-2xs cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Descargar Plantilla Excel</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileTurnosInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition-all flex items-center space-x-2 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4 shrink-0" />
                  <span>Subir Planilla de Turnos</span>
                </button>
                <input type="file" ref={fileTurnosInputRef} accept=".xls,.xlsx,.csv" onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const data = await file.arrayBuffer();
                    const workbook = XLSX.read(data);
                    const rawJson: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
                    
                    const parseExcelDate = (val: any): string => {
                      if (typeof val === 'number') {
                        const date = new Date(Math.round((val - 25569) * 86400 * 1000));
                        return `${date.getUTCDate().toString().padStart(2, '0')}-${(date.getUTCMonth() + 1).toString().padStart(2, '0')}-${date.getUTCFullYear()}`;
                      }
                      return String(val || '').trim();
                    };

                    const parseExcelTime = (val: any): string => {
                      if (typeof val === 'number') {
                        const totalSeconds = Math.round(val * 86400);
                        const hours = Math.floor(totalSeconds / 3600);
                        const minutes = Math.floor((totalSeconds % 3600) / 60);
                        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
                      }
                      return String(val || '').trim();
                    };

                    const normalizedShifts = rawJson.map(row => ({
                      rut: row.rut || row.RUT || row.Rut,
                      nombre: row.nombre || row['Nombre Completo'] || row.Nombre,
                      telefono: row.telefono || row['Teléfono'] || row.Telefono,
                      direccion: row.direccion || row['Dirección Recogida'] || row['Dirección'] || row.Direccion,
                      fecha: parseExcelDate(row.fecha || row['Fecha (DD-MM-AAAA)'] || row.Fecha),
                      hora_entrada: parseExcelTime(row.hora_entrada || row['Hora Entrada (HH:MM)'] || row['Hora Entrada']),
                      hora_salida: parseExcelTime(row.hora_salida || row['Hora Salida (HH:MM)'] || row['Hora Salida']),
                      sede: row.sede || row['Sede Destino'] || row.Sede || row.sede_id
                    }));

                    const { data: res, error } = await supabase.rpc('import_b2b_shifts', { p_shifts: normalizedShifts });
                    if (error) throw error;
                    
                    const count = (res as any)?.turnos_creados ?? rawJson.length;
                    setActionMsg(`✓ ¡Planilla procesada con éxito! Se importaron ${count} turnos corporativos.`);
                    
                    const { data: tData } = await supabase.from('turnos_pasajeros').select('*, pasajero:pasajero_id(nombre_completo, rut)').eq('cliente_corporativo_id', activeClient?.id).order('fecha', {ascending: false});
                    if (tData) setTurnos(tData);
                    
                    if (fileTurnosInputRef.current) fileTurnosInputRef.current.value = '';
                  } catch (err: any) {
                    console.error(err);
                    setActionMsg(`⚠️ Error importando planilla: ${err.message}`);
                  }
                  setTimeout(() => setActionMsg(null), 6500);
                }} className="hidden" />
              </div>
            </div>
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-800 dark:text-gray-200 uppercase tracking-wider flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Matriz de Demanda Cruzada (Entradas vs Salidas) — Semana Actual</span>
              </h4>
              <div className="overflow-x-auto border border-slate-200 dark:border-[#212A38] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#0D1117] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200 dark:border-[#212A38]">
                    <tr>
                      <th className="py-3 px-4">TURNO OPERACIONAL</th>
                      <th className="py-3 px-4">HORARIO INGRESO</th>
                      <th className="py-3 px-4">HORARIO SALIDA</th>
                      <th className="py-3 px-4 text-right">PERSONAL ENTRANDO (RECOJO)</th>
                      <th className="py-3 px-4 text-right">PERSONAL SALIENDO (DOMICILIOS)</th>
                      <th className="py-3 px-4 text-center">ESTADO OPERATIVO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#212A38]">
                    {Object.values(turnos.reduce((acc, t) => {
                      const key = `${t.fecha}_${t.hora_entrada}_${t.hora_salida}`;
                      if (!acc[key]) {
                        acc[key] = {
                          id: key,
                          nombreTurno: `Operación ${t.fecha}`,
                          horaIngreso: t.hora_entrada || '-',
                          horaSalida: t.hora_salida || '-',
                          cantidadEntrando: 0,
                          cantidadSaliendo: 0,
                          estadoSincronizacion: 'sincronizado'
                        };
                      }
                      if (t.hora_entrada) acc[key].cantidadEntrando += 1;
                      if (t.hora_salida) acc[key].cantidadSaliendo += 1;
                      return acc;
                    }, {} as Record<string, any>)).map((t: any) => (
                      <tr key={t.id} className="hover:bg-slate-50/50 dark:hover:bg-[#1C2533]/40">
                        <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">{t.nombreTurno}</td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400">{t.horaIngreso}</td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-amber-600 dark:text-amber-400">{t.horaSalida}</td>
                        <td className="py-3.5 px-4 font-mono font-extrabold text-right text-slate-800 dark:text-gray-200">{t.cantidadEntrando} personas</td>
                        <td className="py-3.5 px-4 font-mono font-extrabold text-right text-slate-800 dark:text-gray-200">{t.cantidadSaliendo} personas</td>
                        <td className="py-3.5 px-4 text-center">
                          {t.estadoSincronizacion === 'sincronizado' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">● Sincronizado</span>
                          ) : (
                            <span className="text-amber-500 font-bold text-[11px] animate-pulse">● Pendiente Confirmación</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-50 dark:bg-[#0D1117] p-3.5 rounded-lg border border-slate-200 dark:border-[#212A38] text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Total estimado de traslados a coordinar para hoy: <strong className="text-slate-800 dark:text-gray-200 font-mono">224 pasajeros programados</strong></span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">Información cargada al Centro de Operaciones</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VISTA 4: RESERVA MANUAL (VIAJES EXCEPCIONALES) */}
      {currentView === 'reserva' && (
        <div className="enterprise-card p-6 max-w-3xl mx-auto bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-5">
          <div className="border-b border-slate-200 dark:border-[#212A38] pb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center">
              <Plus className="w-5 h-5 mr-2 text-indigo-500" />
              <span>Solicitar Viaje Especial o Fuera de Turno</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Coordine un traslado puntual para su personal fuera de los turnos habituales.
            </p>
          </div>

          <form onSubmit={handleCrearReservaManual} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Tipo de Servicio (*):</label>
                <select
                  value={reservaTipo}
                  onChange={(e) => handleTipoServicioChange(e.target.value)}
                  className="enterprise-input w-full font-semibold bg-white dark:bg-[#161D27]"
                >
                  <option value="Hacia el Aeropuerto (Salida de Vuelo)">Hacia el Aeropuerto (Salida de Vuelo)</option>
                  <option value="Desde el Aeropuerto (Llegada de Vuelo)">Desde el Aeropuerto (Llegada de Vuelo)</option>
                  <option value="Traslado Especial / Interurbano">Traslado Especial / Interurbano</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Pasajero / Colaborador (*):</label>
                <input
                  type="text"
                  list="lista-colaboradores"
                  value={reservaPasajero}
                  onChange={(e) => handlePasajeroChange(e.target.value)}
                  placeholder="Ej. Seleccionar de la nómina o escribir nombre"
                  required
                  className="enterprise-input w-full"
                />
                <datalist id="lista-colaboradores">
                  {funcionarios.map((f, idx) => (
                    <option key={f.id || idx} value={f.nombre_completo}>
                      {f.rut ? `${f.rut} — ` : ''}{f.direccion_defecto || 'Sin dirección registrada'}
                    </option>
                  ))}
                </datalist>
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Teléfono Móvil (*):</label>
                <input
                  type="text"
                  value={reservaTelefono}
                  onChange={(e) => setReservaTelefono(e.target.value)}
                  placeholder="+56 9 8111 2233"
                  required
                  className="enterprise-input w-full font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Fecha de Servicio (*):</label>
                <input
                  type="date"
                  value={reservaFecha}
                  onChange={(e) => setReservaFecha(e.target.value)}
                  required
                  className="enterprise-input w-full font-medium"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Hora Exacta (*):</label>
                <input
                  type="time"
                  value={reservaHora}
                  onChange={(e) => setReservaHora(e.target.value)}
                  required
                  className="enterprise-input w-full font-mono font-bold text-blue-600 dark:text-blue-400"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Centro de Costo (Opcional):</label>
                <select
                  value={reservaCentroCosto}
                  onChange={(e) => setReservaCentroCosto(e.target.value)}
                  className="enterprise-input w-full font-medium bg-white dark:bg-[#161D27]"
                >
                  <option value="General / Sin Asignar">General / Sin Asignar</option>
                  <option value="Tripulaciones y Vuelos">Tripulaciones y Vuelos</option>
                  <option value="Operaciones y Turnos Aeropuerto">Operaciones y Turnos Aeropuerto</option>
                  <option value="Mantenimiento y Rampa">Mantenimiento y Rampa</option>
                  <option value="Administración y Gerencia">Administración y Gerencia</option>
                  <option value="Especial / Pasajeros Comerciales">Especial / Pasajeros Comerciales</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="relative">
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Punto de Recogida (*):</label>
                <div className="relative">
                  <input
                    type="text"
                    value={reservaOrigen}
                    onChange={(e) => setReservaOrigen(e.target.value)}
                    onFocus={() => setShowOrigenSug(true)}
                    onBlur={() => setTimeout(() => setShowOrigenSug(false), 250)}
                    placeholder="Ej. Domicilio, Hotel o Aeropuerto"
                    required
                    className="enterprise-input w-full pr-8"
                  />
                  <MapPin className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                </div>
                {showOrigenSug && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-[#1C2533] border border-slate-200 dark:border-[#303B4E] rounded-lg shadow-xl max-h-44 overflow-y-auto">
                    <div className="px-3 py-1 bg-slate-100 dark:bg-[#0D1117] text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">Puntos y Destinos Frecuentes</div>
                    {SUGGERENCIAS_MAPS_BIOBIO.map((s, idx) => (
                      <button key={idx} type="button" onClick={() => { setReservaOrigen(s); setShowOrigenSug(false); }} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#212A38] border-b border-slate-100 dark:border-slate-800 flex items-center">
                        <MapPin className="w-3.5 h-3.5 mr-2 text-blue-500 shrink-0" />
                        <span className="truncate">{s}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative">
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Lugar de Destino (*):</label>
                <div className="relative">
                  <input
                    type="text"
                    value={reservaDestino}
                    onChange={(e) => setReservaDestino(e.target.value)}
                    onFocus={() => setShowDestinoSug(true)}
                    onBlur={() => setTimeout(() => setShowDestinoSug(false), 250)}
                    placeholder="Ej. Aeropuerto Carriel Sur, Talcahuano"
                    required
                    className="enterprise-input w-full pr-8"
                  />
                  <MapPin className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                </div>
                {showDestinoSug && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-[#1C2533] border border-slate-200 dark:border-[#303B4E] rounded-lg shadow-xl max-h-44 overflow-y-auto">
                    <div className="px-3 py-1 bg-slate-100 dark:bg-[#0D1117] text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">Puntos y Destinos Frecuentes</div>
                    {SUGGERENCIAS_MAPS_BIOBIO.map((s, idx) => (
                      <button key={idx} type="button" onClick={() => { setReservaDestino(s); setShowDestinoSug(false); }} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#212A38] border-b border-slate-100 dark:border-slate-800 flex items-center">
                        <MapPin className="w-3.5 h-3.5 mr-2 text-blue-500 shrink-0" />
                        <span className="truncate">{s}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 p-3.5 rounded-lg flex items-start space-x-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong className="text-slate-900 dark:text-white block font-sans">Solicitud en Línea Confirmada:</strong>
                Servicio registrado. La central de operaciones recibirá la solicitud y asignará el móvil oportunamente.
              </div>
            </div>

            <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-[#212A38]">
              <button
                type="submit"
                className="px-6 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-bold text-xs shadow-md transition-all flex items-center space-x-2 cursor-pointer"
              >
                <span>Confirmar Solicitud de Viaje</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VISTA 5: SERVICIOS (MONITOREO OPERACIONAL) */}
      {currentView === 'servicios' && (
        <div className="space-y-4">
          <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-[#212A38] pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center">
                  <Truck className="w-5 h-5 mr-2 text-purple-500" />
                  <span>Servicios Programados y en Ruta</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Supervisión de traslados, conductor asignado, vehículo y estado del viaje en tiempo real.
                </p>
              </div>
              <span className="px-3 py-1 bg-slate-100 dark:bg-slate-800 font-mono text-xs font-bold rounded text-slate-700 dark:text-gray-300">
                Total Servicios: {viajesB2B.length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#0D1117] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200 dark:border-[#212A38]">
                  <tr>
                    <th className="py-3.5 px-4">ID / HORA</th>
                    <th className="py-3.5 px-4">PASAJERO & DEPTO</th>
                    <th className="py-3.5 px-4">ORIGEN ➔ DESTINO FINAL</th>
                    <th className="py-3.5 px-4">CONDUCTOR Y VEHÍCULO</th>
                    <th className="py-3.5 px-4">ESTADO EN TIEMPO REAL</th>
                    <th className="py-3.5 px-4 text-right">ACCIONES</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#212A38]">
                  {viajesB2B.length === 0 ? (
                    <tr><td colSpan={6} className="py-8 text-center text-slate-400">No hay servicios en curso registrados para hoy.</td></tr>
                  ) : (
                    viajesB2B.map((v) => {
                      const conductor = getConductorInfo(v);
                      return (
                        <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1C2533]/60 transition-colors">
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                            <div>#{v.id.substring(0, 7)}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{v.fechaProgramada || 'Inmediato'}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900 dark:text-white">{v.pasajeroNombre}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{v.pasajeroTelefono}</div>
                          </td>
                          <td className="py-3.5 px-4 max-w-xs">
                            <div className="flex items-center font-medium text-slate-800 dark:text-gray-200 truncate">
                              <MapPin className="w-3.5 h-3.5 mr-1 text-blue-500 shrink-0" />
                              <span className="truncate">{v.origenDireccion}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">➔ {v.destinoDireccion}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            {conductor ? (
                              <div className="flex items-center space-x-2">
                                <img src={conductor.avatarUrl} alt="" className="w-7 h-7 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0" />
                                <div>
                                  <div className="font-semibold text-slate-800 dark:text-white text-[11px]">{conductor.nombreCompleto}</div>
                                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">Patente: <strong>{v.vehiculoPlaca || 'Sin Unidad Asignada'}</strong></div>
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 font-mono text-[11px]">En asignación...</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            {v.estado === 'en_camino' || v.estado === 'en_ruta' ? (
                              <span className="text-amber-500 font-bold flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                En Recorrido
                              </span>
                            ) : v.estado === 'finalizado' ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                Finalizado
                              </span>
                            ) : (
                              <span className="text-blue-600 dark:text-blue-400 font-semibold flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-blue-500" />
                                Programado / Asignado
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedViajeGps(v)}
                              className="px-3 py-1.5 rounded-md text-xs font-semibold border border-slate-300 dark:border-[#303B4E] hover:bg-slate-100 dark:hover:bg-[#212A38] text-slate-700 dark:text-slate-200 transition-colors flex items-center space-x-1 ml-auto cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 mr-1 text-purple-500" />
                              <span>Ficha & GPS</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VISTA 6: INDICADORES (BUSINESS INTELLIGENCE & SLA) */}
      {currentView === 'kpis' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38]">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Puntualidad en Rutas</div>
              <div className="text-3xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-2">{kpiData.sla}%</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">● Meta Contractual: 98.0% (Sin Penalizaciones)</div>
            </div>
            <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38]">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Pasajeros Ausentes (No Show)</div>
              <div className="text-3xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-2">{kpiData.ausentismo}%</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">● {kpiData.totalNoShows} pasajeros no presentados en punto de recojo</div>
            </div>
            <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38]">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Servicios Completados</div>
              <div className="text-3xl font-bold font-mono text-slate-900 dark:text-white mt-2">{kpiData.cumplimientoServicios}%</div>
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-2 font-semibold">● {kpiData.viajesEfectivos} de {kpiData.totalViajes} viajes ejecutados sin cancelación</div>
            </div>
          </div>

          <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              Consumo por Centro de Costo ($ CLP)
            </h3>
            <div className="space-y-4 text-xs">
              {kpiData.costosList.length > 0 ? (
                kpiData.costosList.map((c: any, i: number) => (
                  <div key={i} className="space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span className="text-slate-800 dark:text-gray-200">{c.name}:</span>
                      <span className={`font-mono ${c.colorClass}`}>$ {c.amount.toLocaleString('es-CL')} CLP ({c.percent}%)</span>
                    </div>
                    <div className="w-full h-2 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className={`${c.bgClass} h-full`} style={{ width: `${c.percent}%` }} />
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-4 text-center text-slate-400">Sin datos financieros para mostrar en el periodo actual.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VISTA 7: REPORTES */}
      {currentView === 'reportes' && (
        <div className="space-y-6">
          <div className="enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2">
              Descarga de Reportes de Transporte
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
              Exporte en formato Excel el historial completo de traslados, asistencia y puntualidad.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="border border-slate-200 dark:border-[#303B4E] rounded-xl p-5 space-y-4 flex flex-col justify-between">
                <div>
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center font-bold mb-3">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Historial de Servicios y Traslados</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Bitácora completa con patentes, choferes, centros de costo y valorización al día.</p>
                </div>
                <button onClick={() => handleDownloadReporteExcel('Historial_Servicios')} className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm transition-all flex items-center justify-center space-x-1.5 cursor-pointer">
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar Excel (.XLS)</span>
                </button>
              </div>

              <div className="border border-slate-200 dark:border-[#303B4E] rounded-xl p-5 space-y-4 flex flex-col justify-between">
                <div>
                  <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center font-bold mb-3">
                    <Users className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Nóminas de Pasajeros y Ausentismo</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Reporte para RRHH con tasas de presentismo y detalle de uso por colaborador.</p>
                </div>
                <button onClick={() => handleDownloadReporteExcel('Nomina_Ausentismo')} className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm transition-all flex items-center justify-center space-x-1.5 cursor-pointer">
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar Excel (.XLS)</span>
                </button>
              </div>

              <div className="border border-slate-200 dark:border-[#303B4E] rounded-xl p-5 space-y-4 flex flex-col justify-between">
                <div>
                  <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 flex items-center justify-center font-bold mb-3">
                    <BarChart3 className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Auditoría de Puntualidad y SLA Operativo</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Certificación contractual de cumplimiento horario en turnos del Gran Concepción.</p>
                </div>
                <button onClick={() => handleDownloadReporteExcel('Auditoria_SLA')} className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg shadow-sm transition-all flex items-center justify-center space-x-1.5 cursor-pointer">
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar Excel (.XLS)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VISTA 8: SOPORTE (MESA DE AYUDA 24/7 CON CENTRAL TRANSPORTISTA) */}
      {currentView === 'soporte' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-5">
            <div className="border-b border-slate-200 dark:border-[#212A38] pb-4">
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 uppercase">
                Asistencia Directa Transportes
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mt-2">
                Central Operativa {'Neira Transportes'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Canal formal de contacto y emergencias operativas 24/7 en la Región del Biobío.</p>
            </div>

            <div className="space-y-4 text-xs">
              <div className="flex items-start space-x-3">
                <Phone className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <span className="text-slate-400 block font-bold">EMERGENCIAS Y CENTRAL 24/7:</span>
                  <strong className="text-base font-mono text-slate-900 dark:text-white block mt-0.5">+56 41 224 8899</strong>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">+56 9 9888 7766 (Despacho Noche)</span>
                </div>
              </div>

              <div className="flex items-start space-x-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Mail className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                <div>
                  <span className="text-slate-400 block font-bold">EJECUTIVO DE CUENTA ASIGNADO:</span>
                  <strong className="text-slate-900 dark:text-white block text-sm mt-0.5">Matías Vergara Lazo</strong>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Ejecutivo de Cuentas</span>
                  <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400 block mt-0.5">operaciones@neiratransportes.cl</span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 enterprise-card p-6 bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-6">
            <div className="border-b border-slate-200 dark:border-[#212A38] pb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center">
                <Headphones className="w-5 h-5 mr-2 text-blue-500" />
                <span>Crear Solicitud de Soporte</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Canalice dudas operacionales, aumentos de flota o incidencias del portal con su Transportista.</p>
            </div>

            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!newTicketAsunto || !newTicketDesc || !activeClient?.id) return;
              
              const { data, error } = await supabase.from('tickets_soporte').insert({
                cliente_corporativo_id: activeClient.id,
                asunto: newTicketAsunto,
                detalle: newTicketDesc,
                estado: 'Ingresado / En Revisión',
                ejecutivo_asignado: 'Mesa Central'
              }).select().single();
              
              if (error) {
                setActionMsg('⚠️ Error al crear ticket: ' + error.message);
                setTimeout(() => setActionMsg(null), 5500);
                return;
              }
              
              setTickets([data, ...tickets]);
              setActionMsg('✓ Ticket de soporte ingresado con éxito. Su Ejecutivo de Cuenta ha sido notificado.');
              setNewTicketAsunto(''); setNewTicketDesc('');
              setTimeout(() => setActionMsg(null), 5500);
            }} className="space-y-4 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Asunto o Requerimiento Operacional (*):</label>
                <input type="text" value={newTicketAsunto} onChange={e => setNewTicketAsunto(e.target.value)} placeholder="Ej. Modificación puntos de recojo Turno Noche Talcahuano" required className="enterprise-input w-full" />
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Detalle o Explicación (*):</label>
                <textarea value={newTicketDesc} onChange={e => setNewTicketDesc(e.target.value)} rows={3} placeholder="Describa su solicitud o consulta para la central del Transportista..." required className="enterprise-input w-full" />
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-6 py-2.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold rounded-lg shadow-sm transition-all cursor-pointer">
                  Enviar Ticket de Soporte a Central ➔
                </button>
              </div>
            </form>

            <div className="pt-4 border-t border-slate-200 dark:border-[#212A38] space-y-3">
              <h4 className="text-xs font-bold text-slate-700 dark:text-gray-300 uppercase tracking-wider">Historial de Solicitudes</h4>
              <div className="space-y-2">
                {tickets.length === 0 ? (
                  <div className="p-4 text-center text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0D1117] rounded-lg border border-slate-200 dark:border-[#212A38]">
                    No hay tickets de soporte.
                  </div>
                ) : (
                  tickets.map(tk => (
                    <div key={tk.id} className="p-3 bg-slate-50 dark:bg-[#0D1117] rounded-lg border border-slate-200 dark:border-[#212A38] flex items-center justify-between text-xs">
                      <div>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400 mr-2">[{tk.id.substring(0,8)}]</span>
                        <span className="font-bold text-slate-800 dark:text-gray-200">{tk.asunto}</span>
                        <span className="text-[11px] text-slate-400 block mt-0.5">Asignado a: {tk.ejecutivo_asignado || 'Mesa Central'} ({new Date(tk.created_at || new Date()).toLocaleDateString('es-CL')})</span>
                      </div>
                      <span className="px-2 py-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">{tk.estado}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR NUEVO FUNCIONARIO (SEGÚN IMAGEN EXACTA DEL USUARIO) */}
      {showFuncionarioModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="enterprise-card max-w-lg w-full bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] overflow-hidden rounded-xl shadow-2xl animate-in zoom-in-95 duration-150">
            {/* Header Modal - Estilo azul noche exacto a la imagen */}
            <div className="bg-[#0F172A] p-4 flex items-center justify-between text-white">
              <div className="flex items-center space-x-2.5 font-bold text-base">
                <User className="w-5 h-5 text-blue-400 shrink-0" />
                <span>Registrar Nuevo Funcionario</span>
              </div>
              <button onClick={() => setShowFuncionarioModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveFuncionario} className="p-6 space-y-4 text-xs text-slate-800 dark:text-gray-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Nombre Completo *</label>
                  <input
                    type="text"
                    value={newNombre}
                    onChange={(e) => setNewNombre(e.target.value)}
                    placeholder="Ej: Dra. María Paz Solar"
                    required
                    className="enterprise-input w-full py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">RUT / Identificador *</label>
                  <input
                    type="text"
                    value={newRut}
                    onChange={(e) => setNewRut(e.target.value)}
                    placeholder="Ej: 17.890.123-4"
                    required
                    className="enterprise-input w-full py-2 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Centro de Costo *</label>
                  <select
                    value={newCentroCosto}
                    onChange={(e) => setNewCentroCosto(e.target.value)}
                    className="enterprise-input w-full py-2 font-medium bg-white dark:bg-[#161D27]"
                  >
                    <option value="Urgencias">Urgencias Médicas</option>
                    <option value="Operaciones">Operaciones y Planta</option>
                    <option value="Gerencia">Gerencia y Supervisión</option>
                    <option value="Mantenimiento">Mantenimiento Técnico</option>
                    <option value="Laboratorio">Laboratorio de Control</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Preferencia de Turno</label>
                  <select
                    value={newPreferenciaTurno}
                    onChange={(e) => setNewPreferenciaTurno(e.target.value)}
                    className="enterprise-input w-full py-2 font-medium bg-white dark:bg-[#161D27]"
                  >
                    <option value="Turno Diurno">Turno Diurno</option>
                    <option value="Turno Noche">Turno Noche</option>
                    <option value="Rotativo">Rotativo (Diurno/Noche)</option>
                    <option value="Horario Administrativo">Horario Administrativo</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Dirección Principal de Recogida *</label>
                <input
                  type="text"
                  value={newDireccion}
                  onChange={(e) => setNewDireccion(e.target.value)}
                  placeholder="Ej: Av. Chacabuco 1400, Depto 504"
                  required
                  className="enterprise-input w-full py-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Email *</label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="Ej: msolar@empresa.cl"
                    required
                    className="enterprise-input w-full py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Área o Departamento *</label>
                  <input
                    type="text"
                    value={newArea}
                    onChange={(e) => setNewArea(e.target.value)}
                    placeholder="Urgencias Médicas"
                    required
                    className="enterprise-input w-full py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Comuna *</label>
                  <input
                    type="text"
                    value={newComuna}
                    onChange={(e) => setNewComuna(e.target.value)}
                    placeholder="Concepción"
                    required
                    className="enterprise-input w-full py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-gray-300 block mb-1">Teléfono</label>
                  <input
                    type="text"
                    value={newTelefono}
                    onChange={(e) => setNewTelefono(e.target.value)}
                    placeholder="+56 9 "
                    className="enterprise-input w-full py-2 font-mono"
                  />
                </div>
              </div>

              {/* Banner de Viabilidad 2 Horas Hábiles (Exacto a la imagen) */}
              <div className="bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-lg p-3.5 flex items-start space-x-3 text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed mt-4">
                <MapPin className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  Al registrar, <strong>{'Neira Transportes'}</strong> verificará la viabilidad y cobertura de la dirección en un máximo de 2 horas hábiles.
                </span>
              </div>

              <div className="flex justify-end space-x-3 pt-4 border-t border-slate-200 dark:border-[#212A38]">
                <button
                  type="button"
                  onClick={() => setShowFuncionarioModal(false)}
                  className="px-5 py-2.5 rounded-lg border border-slate-300 dark:border-[#303B4E] hover:bg-slate-100 text-slate-700 dark:text-gray-200 font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-bold transition-all shadow-md cursor-pointer"
                >
                  Guardar Funcionario
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL RASTREO GPS EN VIVO (MÓDULO 3 B2B) */}
      {selectedViajeGps && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="enterprise-card p-6 max-w-md w-full bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#212A38] pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">► Motor de Seguimiento en Vivo — Concepción</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Servicio #{selectedViajeGps.id.substring(0, 7)} • {activeClient?.nombreCorporativo}</p>
              </div>
              <button onClick={() => setSelectedViajeGps(null)} className="text-slate-400 hover:text-slate-600 dark:hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            {(() => {
              const cond = getConductorInfo(selectedViajeGps);
              return (
                <div className="space-y-4 text-xs">
                  <div className="flex items-center space-x-3.5 bg-slate-50 dark:bg-[#0D1117] p-3.5 rounded-lg border border-slate-200 dark:border-[#212A38]">
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white text-sm">{selectedViajeGps.conductorNombre || 'Conductor no asignado aún'}</div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5">Unidad: <strong className="text-slate-800 dark:text-gray-200">{selectedViajeGps.vehiculoPlaca || 'Sin Asignar'}</strong></div>
                      <div className="text-emerald-600 dark:text-emerald-400 font-semibold text-[11px] mt-1">
                        ● Viaje administrado por Neira Transportes
                      </div>
                    </div>
                  </div>

                  <div className="bg-[#0F172A] rounded-xl overflow-hidden text-center p-6 border border-slate-700 relative text-gray-100">
                    <div className="absolute top-2 left-3 text-[10px] font-mono text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-700">
                      ⚡ ESTADO DEL VIAJE
                    </div>
                    <MapPin className="w-10 h-10 text-emerald-400 mx-auto mt-4 animate-bounce" />
                    <p className="font-bold text-white mt-2">{selectedViajeGps.estado.replace('_', ' ').toUpperCase()}</p>
                    <p className="text-slate-400 text-[11px] mt-0.5">El enlace de seguimiento en vivo en mapa es enviado al pasajero por SMS al iniciar la ruta.</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-400 block font-bold">ORIGEN RECOJO:</span>
                      <span className="font-semibold text-slate-800 dark:text-gray-200 block truncate mt-0.5">{selectedViajeGps.origenDireccion}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-400 block font-bold">DESTINO FINAL:</span>
                      <span className="font-semibold text-slate-800 dark:text-gray-200 block truncate mt-0.5">{selectedViajeGps.destinoDireccion}</span>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-[#212A38]">
                    <button onClick={() => setSelectedViajeGps(null)} className="px-5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-bold text-xs shadow-sm cursor-pointer">
                      Cerrar Monitor GPS
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
