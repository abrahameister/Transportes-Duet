import React, { useState, useRef } from 'react';
import { UploadCloud, X, CheckCircle2, AlertTriangle, FileSpreadsheet, Loader2, Users, Calendar } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  parseAccionaRosterArrayBuffer,
  type AccionaRosterParseResult
} from '../../lib/accionaRosterParser';

interface AccionaRosterImporterModalProps {
  clienteId: string;
  clienteNombre: string;
  onClose: () => void;
  onImported: (result: {
    pasajeros_creados: number;
    pasajeros_actualizados: number;
    pasajeros_sin_direccion: number;
    turnos_creados: number;
    turnos_actualizados: number;
    turnos_cancelados: number;
    turnos_sin_cambios: number;
    fechaInicio?: string | null;
  }) => void;
}

export const AccionaRosterImporterModal: React.FC<AccionaRosterImporterModalProps> = ({
  clienteId,
  clienteNombre,
  onClose,
  onImported
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [parsed, setParsed] = useState<AccionaRosterParseResult | null>(null);
  const [fechaDesde, setFechaDesde] = useState<string>('');
  const [fechaHasta, setFechaHasta] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setImportError(null);
    setFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const result = parseAccionaRosterArrayBuffer(buffer);
      setParsed(result);
      setFechaDesde(result.fechaInicio || '');
      setFechaHasta(result.fechaFin || '');
    } catch (err: any) {
      console.error('Error leyendo Excel Acciona:', err);
      setParsed(null);
      setParseError(err?.message || 'No se pudo leer el archivo Excel.');
    }
  };

  const handleConfirmImport = async () => {
    if (!parsed || !clienteId) return;
    setIsImporting(true);
    setImportError(null);

    try {
      const payload = parsed.trabajadores.map(w => ({
        rut: w.rut_normalizado,
        nombre_completo: w.nombre_completo,
        area: w.area,
        fuera_radio: w.fuera_radio,
        turnos: w.turnos.filter(t => {
          if (fechaDesde && t.fecha < fechaDesde) return false;
          if (fechaHasta && t.fecha > fechaHasta) return false;
          return true;
        })
      }));

      const { data, error } = await supabase.rpc('import_acciona_roster', {
        p_cliente_id: clienteId,
        p_registros: payload,
        p_fecha_desde: fechaDesde || null,
        p_fecha_hasta: fechaHasta || null
      });

      if (error) throw error;

      onImported({
        pasajeros_creados: Number(data?.pasajeros_creados || 0),
        pasajeros_actualizados: Number(data?.pasajeros_actualizados || 0),
        pasajeros_sin_direccion: Number(data?.pasajeros_sin_direccion || 0),
        turnos_creados: Number(data?.turnos_creados || 0),
        turnos_actualizados: Number(data?.turnos_actualizados || 0),
        turnos_cancelados: Number(data?.turnos_cancelados || 0),
        turnos_sin_cambios: Number(data?.turnos_sin_cambios || 0),
        fechaInicio: fechaDesde || parsed.fechaInicio
      });
    } catch (err: any) {
      console.error('Error importando rol en Supabase:', err);
      setImportError(err?.message || 'Ocurrió un error al guardar el rol en la base de datos.');
    } finally {
      setIsImporting(false);
    }
  };

  const countShiftsInRange = parsed
    ? parsed.trabajadores.reduce(
        (acc, w) =>
          acc +
          w.turnos.filter(
            t =>
              t.estado_dia === 'turno' &&
              (!fechaDesde || t.fecha >= fechaDesde) &&
              (!fechaHasta || t.fecha <= fechaHasta)
          ).length,
        0
      )
    : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] rounded-xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#132238] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-teal-300 block">
              Importador Nativo de Rol Mensual
            </span>
            <h3 className="text-base font-bold mt-0.5">
              Cargar Planilla Excel — {clienteNombre}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1 rounded cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Selector de archivo */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 dark:border-[#303B4E] hover:border-teal-500 rounded-xl p-6 text-center cursor-pointer transition-colors bg-slate-50 dark:bg-[#0D1117]"
          >
            <UploadCloud className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto mb-2" />
            <p className="font-bold text-slate-800 dark:text-white text-sm">
              {fileName ? fileName : 'Selecciona el archivo Excel original de turnos (.xlsx)'}
            </p>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              Sube directamente la planilla mensual tal como llega por correo (ej. SUPERVISORES ROL OCTUBRE V6.xlsx). No necesitas editar ni reordenar columnas.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {parseError && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {importError && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          {parsed && (
            <div className="space-y-4">
              {/* Tarjetas resumen */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38]">
                  <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                    <Users className="w-3 h-3 text-teal-500" /> Colaboradores
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5 font-mono">
                    {parsed.trabajadores.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38]">
                  <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                    <FileSpreadsheet className="w-3 h-3 text-blue-500" /> Turnos a cargar
                  </div>
                  <div className="text-lg font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 font-mono">
                    {countShiftsInRange}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38]">
                  <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-amber-500" /> Días detectados
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5 font-mono">
                    {parsed.fechas.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38]">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Áreas</div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mt-1 truncate" title={parsed.areas.join(', ')}>
                    {parsed.areas.join(', ')}
                  </div>
                </div>
              </div>

              {/* Rango de fechas a importar */}
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#212A38] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-800 dark:text-white">Rango de fechas a importar</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Si subes una versión actualizada (ej. V6/V7), solo se actualizan los cambios sin duplicar turnos.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="date"
                    value={fechaDesde}
                    onChange={e => setFechaDesde(e.target.value)}
                    className="enterprise-input text-xs py-1.5"
                  />
                  <span className="text-slate-400 font-bold">→</span>
                  <input
                    type="date"
                    value={fechaHasta}
                    onChange={e => setFechaHasta(e.target.value)}
                    className="enterprise-input text-xs py-1.5"
                  />
                </div>
              </div>

              {/* Advertencias */}
              {parsed.advertencias.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1">
                  {parsed.advertencias.map((adv, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-[11px]">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>{adv}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Vista previa de colaboradores */}
              <div className="border border-slate-200 dark:border-[#212A38] rounded-lg overflow-hidden">
                <div className="bg-slate-50 dark:bg-[#0D1117] px-3 py-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase border-b border-slate-200 dark:border-[#212A38]">
                  Vista previa de colaboradores detectados ({parsed.trabajadores.length})
                </div>
                <div className="max-h-52 overflow-y-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-100/70 dark:bg-[#0D1117] text-slate-500 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Colaborador</th>
                        <th className="py-2 px-3">RUT</th>
                        <th className="py-2 px-3">Área</th>
                        <th className="py-2 px-3 text-center">Turnos en rango</th>
                        <th className="py-2 px-3">Obs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#212A38]">
                      {parsed.trabajadores.slice(0, 30).map((w, idx) => {
                        const activeInRange = w.turnos.filter(
                          t =>
                            t.estado_dia === 'turno' &&
                            (!fechaDesde || t.fecha >= fechaDesde) &&
                            (!fechaHasta || t.fecha <= fechaHasta)
                        ).length;
                        return (
                          <tr key={`${w.nombre_completo}-${idx}`}>
                            <td className="py-1.5 px-3 font-semibold text-slate-800 dark:text-gray-200">
                              {w.nombre_completo}
                            </td>
                            <td className="py-1.5 px-3 font-mono text-slate-500">
                              {w.rut_normalizado || <span className="italic text-amber-600">Sin RUT</span>}
                            </td>
                            <td className="py-1.5 px-3">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#212A38] font-bold text-[10px]">
                                {w.area}
                              </span>
                            </td>
                            <td className="py-1.5 px-3 text-center font-mono font-bold text-teal-600 dark:text-teal-400">
                              {activeInRange}
                            </td>
                            <td className="py-1.5 px-3">
                              {w.fuera_radio && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                                  FUERA RADIO
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {parsed.trabajadores.length > 30 && (
                    <div className="p-2 text-center text-[11px] text-slate-400 bg-slate-50 dark:bg-[#0D1117]">
                      ... y {parsed.trabajadores.length - 30} colaboradores más.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isImporting}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-[#212A38] cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={!parsed || isImporting || countShiftsInRange === 0}
            className="px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isImporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Importando rol...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Confirmar e Importar Turnos</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
