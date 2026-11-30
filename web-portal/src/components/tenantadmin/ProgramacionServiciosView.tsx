import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { useToast } from '../ui/Toast';
import { supabase } from '../../lib/supabase';
import { RoutePlanner, NominatimGeocoder } from '../../lib/routePlanner';
import { ProgramacionDiariaAccionaView } from './ProgramacionDiariaAccionaView';
import { UploadCloud, PlusCircle, Calendar, CheckCircle, ArrowRight, MapPin, Download, FileText, Sparkles, Users } from 'lucide-react';
import * as XLSX from 'xlsx';

const GOOGLE_MAPS_CHILE_SUGGESTIONS = [
  'Aeropuerto Carriel Sur, Talcahuano, Región del Biobío',
  'Siderúrgica Huachipato, Gran Bretaña 2910, Talcahuano',
  'Plaza Independencia 400, Concepción Centro',
  'Barrio Universitario UdeC, Chacabuco, Concepción',
  'Planta Forestal Arauco, Camino Coronel - Lota km 19, Coronel',
  'Parque Industrial Escuadrón, Coronel',
  'Casino Marina del Sol, Calle A 809, Talcahuano',
  'Mall Plaza Trebol, Jorge Alessandri 3177, Talcahuano',
  'Av. Pedro de Valdivia 1200, Concepción',
  'San Pedro de la Paz, Huerto de los Olivos 45, Concepción',
  'Clínica Sanatorio Alemán, Pedro de Valdivia 801, Concepción',
  'Aeropuerto Internacional Arturo Merino Benítez (AMB), Pudahuel, Santiago',
  'Av. Vitacura 2670, Las Condes, Santiago',
  'Plaza Baquedano / Italia, Providencia, Santiago',
  'Puerto Lirquén, Recinto Portuario s/n, Penco',
  'Planta Cementos Bío Bío, Talcahuano'
];

export const ProgramacionServiciosView: React.FC = () => {
  const { clientes, crearViaje, activeClienteB2BId } = useApp();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileTurnosInputRef = useRef<HTMLInputElement>(null);
  const [clienteB2bId, setClienteB2bId] = useState<string>(clientes[0]?.id || '');
  const activeClientObj = clientes.find(c => c.id === activeClienteB2BId) || clientes[0];
  const currentDateTime = new Date().toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' hrs';
  const [subMode, setSubMode] = useState<'tablero_diario' | 'manual' | 'turnos_b2b'>('tablero_diario');
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [rutasPropuestas, setRutasPropuestas] = useState<any[]>([]);
  const [isPlanning, setIsPlanning] = useState(false);
  const [vehiculosDb, setVehiculosDb] = useState<any[]>([]);
  const [conductoresDb, setConductoresDb] = useState<any[]>([]);
  const [showOrigenSuggestions, setShowOrigenSuggestions] = useState(false);
  const [showDestinoSuggestions, setShowDestinoSuggestions] = useState(false);

  // Form state para Carga Manual en Concepción / Chile
  const [clienteId, setClienteId] = useState<string>(clientes[0]?.id || '');
  const [pasajeroNombre, setPasajeroNombre] = useState<string>('');
  const [pasajeroTelefono, setPasajeroTelefono] = useState<string>('');
  const [origen, setOrigen] = useState<string>('');
  const [destino, setDestino] = useState<string>('');
  const [monto, setMonto] = useState<number>(18500);

  
  const planificarTurnos = async () => {
    setIsPlanning(true);
    try {
      // 1. Fetch Turnos
      const { data: turnosData, error: turnosErr } = await supabase.from('turnos_pasajeros')
        .select('*, pasajero:pasajeros(nombre_completo, direccion_defecto, latitud_defecto, longitud_defecto)')
        .eq('estado', 'programado');
      if (turnosErr) throw turnosErr;

      // 2. Fetch Vehiculos
      const { data: vehData, error: vehErr } = await supabase.from('vehiculos').select('*');
      if (vehErr) throw vehErr;
      setVehiculosDb(vehData || []);

      // 3. Fetch Conductores
      const { data: condData, error: condErr } = await supabase.from('conductores').select('*');
      if (condErr) throw condErr;
      setConductoresDb(condData || []);

      if (!turnosData || turnosData.length === 0) {
        toast.warning('No hay turnos programados para planificar.', 'Sin Turnos');
        setIsPlanning(false);
        return;
      }

      // 4. Proponer Rutas
      const geocoder = new NominatimGeocoder();
      const planner = new RoutePlanner(geocoder);
      const propuestas = await planner.plan(turnosData, vehData, condData);
      setRutasPropuestas(propuestas);
      toast.info(`Se han propuesto ${propuestas.length} rutas operacionales.`, 'Planificación Generada');
    } catch (e: any) {
      console.error(e);
      toast.error('Error planificando turnos: ' + e.message, 'Fallo de Planificación');
    } finally {
      setIsPlanning(false);
    }
  };

  const confirmarPlanificacion = async () => {
    try {
      const { data, error } = await supabase.rpc('create_planned_trips', { p_rutas: rutasPropuestas });
      if (error) throw error;
      toast.success(`${data.rutas_creadas} rutas confirmadas y viajes creados exitosamente.`, 'Planificación Confirmada');
      setRutasPropuestas([]);
    } catch (e: any) {
      console.error(e);
      toast.error('Error confirmando planificación: ' + e.message, 'Error de Confirmación');
    }
  };

  const handleUploadExcelTurnos = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
        cliente_corporativo_id: clienteB2bId,
        rut: row.rut || row.RUT || row.Rut,
        nombre: row.nombre || row['Nombre Completo'] || row.Nombre,
        telefono: row.telefono || row['Teléfono'] || row.Telefono,
        direccion: row.direccion || row['Dirección Recogida'] || row['Dirección'] || row.Direccion,
        fecha: parseExcelDate(row.fecha || row['Fecha (DD-MM-AAAA)'] || row.Fecha),
        hora_entrada: parseExcelTime(row.hora_entrada || row['Hora Entrada (HH:MM)'] || row['Hora Entrada']),
        hora_salida: parseExcelTime(row.hora_salida || row['Hora Salida (HH:MM)'] || row['Hora Salida']),
        sede: row.sede || row['Sede Destino'] || row.Sede || row.sede_id
      }));

      // Add the active client B2B id to the import RPC
      const { data: res, error } = await supabase.rpc('import_b2b_shifts', { p_shifts: normalizedShifts });
      if (error) throw error;
      
      const count = (res as any)?.turnos_creados ?? rawJson.length;
      toast.success(`Planilla procesada con éxito. Se importaron ${count} turnos.`, 'Importación de Turnos');
      if (fileTurnosInputRef.current) fileTurnosInputRef.current.value = '';
    } catch (err: any) {
      console.error(err);
      toast.error('Error importando planilla: ' + err.message, 'Fallo de Importación');
    }
  };

  const handleUpdateRuta = (rutaId: string, campo: string, valor: string) => {
    setRutasPropuestas(prev => prev.map(r => r.id === rutaId ? { ...r, [campo]: valor } : r));
  };

  const filteredOrigenSuggestions = GOOGLE_MAPS_CHILE_SUGGESTIONS.filter(s =>
    !origen || s.toLowerCase().includes(origen.toLowerCase())
  ).slice(0, 5);

  const filteredDestinoSuggestions = GOOGLE_MAPS_CHILE_SUGGESTIONS.filter(s =>
    !destino || s.toLowerCase().includes(destino.toLowerCase())
  ).slice(0, 5);

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const clienteSeleccionado = clientes.find(c => c.id === clienteId);
    await crearViaje({
      clienteCorporativoId: clienteId,
      clienteNombre: clienteSeleccionado?.nombreCorporativo || 'Cliente',
      pasajeroNombre,
      pasajeroTelefono,
      origenDireccion: origen || 'Aeropuerto Carriel Sur, Talcahuano, Región del Biobío',
      destinoDireccion: destino || 'Plaza Independencia 400, Concepción Centro',
      montoEstimado: Number(monto),
      fechaProgramada: 'Inmediato (Hoy)'
    });

    toast.success('Viaje cargado exitosamente en el tablero de Torre de Control.', 'Viaje Programado');
    setPasajeroNombre('');
    setPasajeroTelefono('');
    setOrigen('');
    setDestino('');
  };

  return (
    <div className="space-y-6">
      {saveSuccess && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between animate-in fade-in duration-200">
          <span className="flex items-center"><CheckCircle className="w-4 h-4 mr-2" /> {saveSuccess}</span>
        </div>
      )}

      {/* Selectores de Modalidad de Carga */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          onClick={() => setSubMode('tablero_diario')}
          className={`p-4 rounded-lg text-left border transition-all flex items-center justify-between cursor-pointer ${
            subMode === 'tablero_diario'
              ? 'bg-teal-700 text-white border-teal-700 shadow-md'
              : 'bg-white dark:bg-[#161D27] text-slate-700 dark:text-gray-300 border-slate-200 dark:border-[#212A38] hover:border-teal-400'
          }`}
        >
          <div>
            <div className="text-xs font-bold uppercase tracking-wider mb-0.5 flex items-center">
              <Calendar className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              Recogidas y Zarpes
            </div>
            <div className={`text-[11px] ${subMode === 'tablero_diario' ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'}`}>
              Rol Acciona, móviles y tablero cliente
            </div>
          </div>
          <ArrowRight className={`w-4 h-4 ${subMode === 'tablero_diario' ? 'text-white' : 'text-slate-400'}`} />
        </button>

        <button
          onClick={() => setSubMode('manual')}
          className={`p-4 rounded-lg text-left border transition-all flex items-center justify-between cursor-pointer ${
            subMode === 'manual'
              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-900 dark:border-white shadow-md'
              : 'bg-white dark:bg-[#161D27] text-slate-700 dark:text-gray-300 border-slate-200 dark:border-[#212A38] hover:border-slate-400'
          }`}
        >
          <div>
            <div className="text-xs font-bold uppercase tracking-wider mb-0.5 flex items-center">
              <PlusCircle className="w-3.5 h-3.5 mr-1.5 text-blue-500 shrink-0" />
              Nuevo Viaje
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Crear un viaje puntual</div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          onClick={() => setSubMode('turnos_b2b')}
          className={`p-4 rounded-lg text-left border transition-all flex items-center justify-between cursor-pointer ${
            subMode === 'turnos_b2b'
              ? 'bg-blue-700 text-white border-blue-700 shadow-md'
              : 'bg-white dark:bg-[#161D27] text-slate-700 dark:text-gray-300 border-slate-200 dark:border-[#212A38] hover:border-blue-400'
          }`}
        >
          <div>
            <div className="text-xs font-bold uppercase tracking-wider mb-0.5 flex items-center">
              <Users className="w-3.5 h-3.5 mr-1.5 text-blue-500 shrink-0" />
              Planificador General
            </div>
            <div className={`text-[11px] ${subMode === 'turnos_b2b' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
              Importador estándar y propuestas
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      {/* CONTENIDO PRINCIPAL: TABLERO DIARIO RECOGIDAS & ZARPES */}
      {subMode === 'tablero_diario' && <ProgramacionDiariaAccionaView />}

      {/* CONTENIDO 1: CARGA MANUAL */}
      {subMode === 'manual' && (
        <div className="enterprise-card p-6 space-y-5">
          <div className="border-b border-slate-200 dark:border-[#212A38] pb-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Nuevo Viaje</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Ingresa los datos para programar un viaje directo.</p>
          </div>

          <form onSubmit={handleSubmitManual} className="space-y-4 max-w-3xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-gray-300 block mb-1">Empresa / Cliente:</label>
                <select
                  value={clienteId}
                  onChange={(e) => setClienteId(e.target.value)}
                  className="enterprise-input w-full text-xs"
                >
                  {clientes.map(cl => (
                    <option key={cl.id} value={cl.id} className="bg-white dark:bg-[#0D1117] text-slate-900 dark:text-gray-200">
                      {cl.nombreCorporativo} (RUT: {cl.rutIdentificador})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-gray-300 block mb-1">Tarifa Estimada ($ CLP):</label>
                <input
                  type="number"
                  step="500"
                  value={monto}
                  onChange={(e) => setMonto(Number(e.target.value))}
                  required
                  className="enterprise-input w-full text-xs font-mono font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-gray-300 block mb-1">Nombre del Pasajero:</label>
                <input
                  type="text"
                  value={pasajeroNombre}
                  onChange={(e) => setPasajeroNombre(e.target.value)}
                  placeholder="Ej. Juan Pérez"
                  required
                  className="enterprise-input w-full text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-gray-300 block mb-1">Teléfono de Contacto:</label>
                <input
                  type="text"
                  value={pasajeroTelefono}
                  onChange={(e) => setPasajeroTelefono(e.target.value)}
                  placeholder="+56 9 9123 4567"
                  required
                  className="enterprise-input w-full text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="relative">
                <label className="text-xs font-medium text-slate-700 dark:text-gray-300 block mb-1">
                  Origen / Punto de Recogida (*):
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={origen}
                    onChange={(e) => setOrigen(e.target.value)}
                    onFocus={() => setShowOrigenSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowOrigenSuggestions(false), 250)}
                    placeholder="Ej. Aeropuerto Carriel Sur, Talcahuano"
                    required
                    className="enterprise-input w-full text-xs pr-8"
                  />
                  <MapPin className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                </div>
                {showOrigenSuggestions && filteredOrigenSuggestions.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-[#1C2533] border border-slate-200 dark:border-[#303B4E] rounded-lg shadow-xl overflow-hidden text-xs max-h-48 overflow-y-auto">
                    <div className="px-3 py-1 bg-slate-100 dark:bg-[#0D1117] text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center justify-between">
                      <span>Puntos y Destinos Frecuentes</span>
                      <Sparkles className="w-3 h-3 text-amber-500" />
                    </div>
                    {filteredOrigenSuggestions.map((sug, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => { setOrigen(sug); setShowOrigenSuggestions(false); }}
                        className="w-full text-left px-3 py-2.5 hover:bg-blue-50 dark:hover:bg-[#212A38] text-slate-800 dark:text-gray-200 flex items-center transition-colors border-b border-slate-100 dark:border-[#212A38] last:border-none"
                      >
                        <MapPin className="w-3.5 h-3.5 mr-2 text-blue-500 shrink-0" />
                        <span className="truncate">{sug}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative">
                <label className="text-xs font-medium text-slate-700 dark:text-gray-300 block mb-1">
                  Destino (*):
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={destino}
                    onChange={(e) => setDestino(e.target.value)}
                    onFocus={() => setShowDestinoSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowDestinoSuggestions(false), 250)}
                    placeholder="Ej. Parque Industrial Escuadrón, Coronel"
                    required
                    className="enterprise-input w-full text-xs pr-8"
                  />
                  <MapPin className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                </div>
                {showDestinoSuggestions && filteredDestinoSuggestions.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-[#1C2533] border border-slate-200 dark:border-[#303B4E] rounded-lg shadow-xl overflow-hidden text-xs max-h-48 overflow-y-auto">
                    <div className="px-3 py-1 bg-slate-100 dark:bg-[#0D1117] text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center justify-between">
                      <span>Puntos y Destinos Frecuentes</span>
                      <Sparkles className="w-3 h-3 text-amber-500" />
                    </div>
                    {filteredDestinoSuggestions.map((sug, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => { setDestino(sug); setShowDestinoSuggestions(false); }}
                        className="w-full text-left px-3 py-2.5 hover:bg-blue-50 dark:hover:bg-[#212A38] text-slate-800 dark:text-gray-200 flex items-center transition-colors border-b border-slate-100 dark:border-[#212A38] last:border-none"
                      >
                        <MapPin className="w-3.5 h-3.5 mr-2 text-blue-500 shrink-0" />
                        <span className="truncate">{sug}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors shadow-sm"
              >
                Crear y Programar Viaje
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONTENIDO 4: TURNOS B2B — DEMANDA DE CLIENTES CORPORATIVOS */}
      {subMode === 'turnos_b2b' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-4 border-b border-slate-200 dark:border-[#212A38] pb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Programación de Turnos</h3>
              <p className="text-xs text-slate-500">Carga planillas de turnos de tus clientes o genera rutas automáticas.</p>
            </div>
            
            <div className="flex items-center gap-2">
              <select
                value={clienteB2bId}
                onChange={(e) => setClienteB2bId(e.target.value)}
                className="enterprise-input text-xs"
              >
                <option value="">Seleccione Cliente...</option>
                {clientes.map(cl => (
                  <option key={cl.id} value={cl.id}>
                    {cl.nombreCorporativo}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  if (!clienteB2bId) {
                    toast.warning('Seleccione un cliente corporativo antes de importar la nómina.', 'Atención');
                    return;
                  }
                  fileTurnosInputRef.current?.click();
                }}
                className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow flex items-center gap-1.5"
              >
                <UploadCloud className="w-4 h-4" />
                Subir Planilla
              </button>
              <input type="file" ref={fileTurnosInputRef} accept=".xls,.xlsx,.csv" onChange={handleUploadExcelTurnos} className="hidden" />

              <button 
                onClick={planificarTurnos} 
                disabled={isPlanning}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow disabled:opacity-50 flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                {isPlanning ? 'Procesando...' : 'Planificar Rutas'}
              </button>
            </div>
          </div>
          
          {rutasPropuestas.length === 0 && !isPlanning && (
            <div className="enterprise-card p-8 text-center text-slate-500">
              Presiona "Planificar Rutas" para agrupar los turnos pendientes en viajes.
            </div>
          )}

          {rutasPropuestas.map((ruta, i) => (
            <div key={ruta.id} className="enterprise-card p-4 space-y-3">
              <div className="flex justify-between items-center border-b pb-2">
                <div className="font-bold text-sm text-slate-800 dark:text-gray-200">
                  Ruta {i+1} — {ruta.tipo_viaje.toUpperCase()} ({ruta.fecha_programada.substring(11, 16)})
                </div>
                <div className="text-xs text-slate-500">Pasajeros: {ruta.pasajeros.length}</div>
              </div>

              <div className="text-xs space-y-1">
                <div><span className="font-semibold">Origen:</span> {ruta.origen_direccion}</div>
                <div><span className="font-semibold">Destino:</span> {ruta.destino_direccion}</div>
              </div>

              <div className="grid grid-cols-2 gap-4 mt-2">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase">Vehículo Sugerido</label>
                  <select 
                    value={ruta.vehiculo_id} 
                    onChange={(e) => handleUpdateRuta(ruta.id, 'vehiculo_id', e.target.value)}
                    className="w-full text-xs p-1.5 border rounded mt-1"
                  >
                    {vehiculosDb.map(v => (
                      <option key={v.id} value={v.id}>{v.patente} (Cap: {v.capacidad})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 uppercase">Conductor Sugerido</label>
                  <select 
                    value={ruta.conductor_id} 
                    onChange={(e) => handleUpdateRuta(ruta.id, 'conductor_id', e.target.value)}
                    className="w-full text-xs p-1.5 border rounded mt-1"
                  >
                    {conductoresDb.map(c => (
                      <option key={c.id} value={c.id}>{c.nombre_completo}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2">
                <label className="text-[10px] font-semibold text-slate-500 uppercase">Orden de Paradas</label>
                <ul className="text-[11px] text-slate-700 dark:text-gray-300 pl-4 list-decimal mt-1">
                  {ruta.pasajeros.map(p => (
                    <li key={p.pasajero_id}>{p.nombre} — {p.direccion}</li>
                  ))}
                </ul>
              </div>
            </div>
          ))}

          {rutasPropuestas.length > 0 && (
            <div className="flex justify-end pt-4">
              <button 
                onClick={confirmarPlanificacion}
                className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-md"
              >
                Confirmar y Crear Viajes
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
