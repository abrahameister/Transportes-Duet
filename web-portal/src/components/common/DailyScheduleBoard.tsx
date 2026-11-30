import React, { useMemo, useRef } from 'react';
import { Plane, AlertTriangle, Printer, Calendar } from 'lucide-react';
import {
  buildComputedScheduleBoard,
  type DailyScheduleBoardData
} from '../../lib/scheduleBoardUtils';

interface DailyScheduleBoardProps {
  data: DailyScheduleBoardData;
  brandName?: string;
  showPrintButton?: boolean;
  emptyMessage?: string;
}

export const DailyScheduleBoard: React.FC<DailyScheduleBoardProps> = ({
  data,
  brandName = 'Neira Transportes',
  showPrintButton = true,
  emptyMessage
}) => {
  const printRef = useRef<HTMLDivElement>(null);

  const computed = useMemo(() => buildComputedScheduleBoard(data), [data]);

  const totalMoviles = useMemo(
    () => computed.bloques.reduce((acc, b) => acc + b.moviles.length, 0),
    [computed.bloques]
  );

  const totalPasajeros = useMemo(
    () =>
      computed.bloques.reduce(
        (acc, b) => acc + b.moviles.reduce((s, m) => s + m.pasajeros.length, 0),
        0
      ),
    [computed.bloques]
  );

  const handlePrint = () => {
    if (!printRef.current) return;
    const printWindow = window.open('', '_blank', 'width=1120,height=820');
    if (!printWindow) {
      window.print();
      return;
    }

    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map(el => el.outerHTML)
      .join('\n');

    const origin = window.location.origin;
    const htmlWithAbsLogo = printRef.current.outerHTML.replace(
      /src="\/Neira_Logo\.png"/g,
      `src="${origin}/Neira_Logo.png"`
    );

    printWindow.document.write(`
      <!doctype html>
      <html lang="es">
        <head>
          <meta charset="utf-8" />
          <title>${computed.titulo} — ${computed.fecha_formateada}</title>
          ${styles}
          <style>
            @page { size: landscape; margin: 10mm; }
            body {
              background: #F4F6FA !important;
              color: #0F172A !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
              margin: 0;
              padding: 16px;
            }
            .no-print { display: none !important; }
          </style>
        </head>
        <body>
          ${htmlWithAbsLogo}
          <script>
            window.onload = function() {
              setTimeout(function() { window.print(); }, 250);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  if (computed.bloques.length === 0) {
    return (
      <div className="bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#212A38] rounded-xl p-10 text-center space-y-2">
        <Calendar className="w-10 h-10 text-slate-400 mx-auto opacity-70" />
        <h4 className="text-sm font-bold text-slate-800 dark:text-white">
          Sin programación de {data.tipo === 'recogidas' ? 'Recogidas' : 'Zarpes'} para {computed.fecha_formateada}
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          {emptyMessage ||
            'Aún no se ha publicado la programación para esta fecha. Seleccione otro día o consulte con la central de operaciones.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {showPrintButton && (
        <div className="flex justify-end no-print">
          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#303B4E] bg-white dark:bg-[#161D27] hover:bg-slate-50 dark:hover:bg-[#212A38] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#B91C1C]" />
            <span>Imprimir / Guardar PDF</span>
          </button>
        </div>
      )}

      {/* CONTENEDOR EJECUTIVO NEIRA TRANSPORTES (FONDO CLARO PARA MÁXIMA LEGIBILIDAD, CORREO Y PDF) */}
      <div
        ref={printRef}
        className="bg-[#F4F6FA] text-[#0F172A] rounded-2xl p-4 sm:p-6 border border-[#DCE3EE] shadow-sm space-y-5 font-sans"
      >
        {/* Cabecera Ejecutiva con Logo Oficial Neira Transportes */}
        <div className="bg-white rounded-xl border border-[#DCE3EE] overflow-hidden shadow-2xs">
          {/* Franja bicolor corporativa Neira: Rojo + Azul Marino */}
          <div className="h-1.5 w-full flex">
            <div className="w-2/5 bg-[#B91C1C]" />
            <div className="w-3/5 bg-[#103778]" />
          </div>

          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="bg-white rounded-lg p-1.5 border border-slate-100 shrink-0">
                <img
                  src="/Neira_Logo.png"
                  alt={brandName}
                  className="h-12 sm:h-14 w-auto object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[10px] font-extrabold uppercase tracking-wider mb-1">
                  <span>
                    {data.tipo === 'recogidas'
                      ? 'Programación Diaria · Recogidas'
                      : 'Programación Diaria · Zarpes'}
                  </span>
                </div>
                <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#0F274A] leading-tight uppercase">
                  {computed.titulo}
                </h2>
                <p className="text-xs sm:text-[13px] text-[#475569] mt-0.5 font-medium">
                  {computed.subtitulo}
                </p>
              </div>
            </div>

            <div className="sm:text-right shrink-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3.5 py-2.5">
              {data.cliente_nombre && (
                <div className="text-xs font-extrabold text-[#0F274A]">
                  {data.cliente_nombre}
                </div>
              )}
              <div className="text-[11px] font-semibold text-[#64748B] mt-0.5">
                {computed.bloques.length} {data.tipo === 'recogidas' ? 'ingreso(s)' : 'zarpe(s)'} · {totalMoviles} móvil(es) · {totalPasajeros} pasajero(s)
              </div>
            </div>
          </div>
        </div>

        {/* Grilla de tarjetas por bloque de Ingreso o Zarpe (2 columnas en desktop) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {computed.bloques.map(bloque => (
            <div
              key={`${bloque.hora_bloque}_${bloque.salida_dia_siguiente_bloque ? 'next' : 'same'}`}
              className="bg-white rounded-xl border border-[#DCE3EE] border-t-[3px] border-t-[#103778] shadow-xs p-4 sm:p-5 space-y-4 break-inside-avoid"
            >
              {/* Encabezado de tarjeta */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EEF2F7]">
                <h3 className="text-base sm:text-lg font-extrabold text-[#0F274A] tracking-tight">
                  {data.tipo === 'recogidas'
                    ? `Ingreso ${bloque.hora_bloque}`
                    : `Zarpe ${bloque.hora_bloque}${bloque.salida_dia_siguiente_bloque ? '*' : ''}`}
                </h3>
                {data.tipo === 'recogidas' && bloque.llegadas_resumen && (
                  <span className="px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-bold text-[#103778] tabular-nums">
                    Llegada {bloque.llegadas_resumen}
                  </span>
                )}
                {data.tipo === 'zarpes' && (
                  <span className="px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-bold text-[#103778]">
                    Desde {data.sede_nombre || 'Aeropuerto de Concepción'}
                  </span>
                )}
              </div>

              {/* Sub-tablas por Móvil */}
              <div className="space-y-4">
                {bloque.moviles.map((movil, mIdx) => (
                  <div key={movil.viaje_id || `${movil.etiqueta_movil}-${mIdx}`} className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#B91C1C] tracking-tight">
                        {movil.etiqueta_movil}
                      </span>
                      {(movil.vehiculo_patente || movil.conductor_nombre) && (
                        <span className="text-[11px] text-[#64748B] font-semibold">
                          {[movil.conductor_nombre, movil.vehiculo_patente].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          {data.tipo === 'recogidas' ? (
                            <tr className="bg-[#0F274A] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
                              <th className="py-2 px-2.5 w-9 text-center">N°</th>
                              <th className="py-2 px-2.5">PASAJERO</th>
                              <th className="py-2 px-2.5 w-24 text-center">RECOGIDA</th>
                              <th className="py-2 px-2.5 w-24 text-center">SALIDA</th>
                            </tr>
                          ) : (
                            <tr className="bg-[#0F274A] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
                              <th className="py-2 px-2.5 w-9 text-center">N°</th>
                              <th className="py-2 px-2.5">PASAJERO</th>
                              <th className="py-2 px-2.5 w-36">SECTOR / COMUNA</th>
                              <th className="py-2 px-2.5 w-20 text-center">ZARPE</th>
                            </tr>
                          )}
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {data.tipo === 'zarpes' && (
                            <tr className="bg-[#EFF6FF] text-[#103778] font-bold text-[11px]">
                              <td className="py-2 px-2.5" />
                              <td colSpan={2} className="py-2 px-2.5">
                                <span className="inline-flex items-center gap-1.5">
                                  <Plane className="w-3.5 h-3.5 shrink-0 text-[#B91C1C]" />
                                  <span>{data.sede_nombre || 'Aeropuerto de Concepción'} · Inicio de ruta</span>
                                </span>
                              </td>
                              <td className="py-2 px-2.5 text-center font-extrabold tabular-nums">
                                {movil.hora_zarpe || bloque.hora_bloque}
                                {bloque.salida_dia_siguiente_bloque ? '*' : ''}
                              </td>
                            </tr>
                          )}

                          {movil.pasajeros.map((pax, pIdx) => (
                            <tr
                              key={pax.viaje_pasajero_id || `${pax.pasajero_id}-${pIdx}`}
                              className={pIdx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}
                            >
                              <td className="py-2 px-2.5 text-center text-[#64748B] font-semibold tabular-nums">
                                {pax.orden}
                              </td>
                              <td className="py-2 px-2.5 text-[#111827] font-medium">
                                {pax.nombre}
                              </td>

                              {data.tipo === 'recogidas' ? (
                                <>
                                  <td className="py-2 px-2.5 text-center font-bold text-[#0F274A] tabular-nums">
                                    {pax.hora_recogida || '--:--'}
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-center font-bold tabular-nums leading-tight ${
                                      pax.salida_distinta_mayoria
                                        ? 'bg-[#FEF3C7] text-[#92400E]'
                                        : pax.hora_salida
                                          ? 'text-[#111827]'
                                          : 'text-[#475569] text-[11px] font-semibold'
                                    }`}
                                  >
                                    {pax.salida_label}
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="py-2 px-2.5 text-[#334155] font-medium">
                                    {pax.comuna || 'Sin sector'}
                                  </td>
                                  <td className="py-2 px-2.5 text-center font-bold text-[#0F274A] tabular-nums">
                                    {movil.hora_zarpe || bloque.hora_bloque}
                                    {pax.salida_dia_siguiente || bloque.salida_dia_siguiente_bloque ? '*' : ''}
                                  </td>
                                </>
                              )}
                            </tr>
                          ))}

                          {data.tipo === 'recogidas' && (
                            <tr className="bg-[#EFF6FF] text-[#103778] font-bold text-[11px]">
                              <td className="py-2 px-2.5" />
                              <td className="py-2 px-2.5">
                                <span className="inline-flex items-center gap-1.5">
                                  <Plane className="w-3.5 h-3.5 shrink-0 text-[#B91C1C]" />
                                  <span>{data.sede_nombre || 'Aeropuerto de Concepción'} · Fin de ruta</span>
                                </span>
                              </td>
                              <td className="py-2 px-2.5 text-center font-extrabold tabular-nums">
                                {movil.hora_llegada_estimada || '--:--'}
                              </td>
                              <td className="py-2 px-2.5" />
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Pie: Nota importante + Leyenda */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch pt-1">
          <div
            className={`${
              data.tipo === 'recogidas' && computed.tiene_salidas_distintas
                ? 'lg:col-span-2'
                : 'lg:col-span-3'
            } bg-[#FEF9E7] border border-[#EAB308] border-l-4 rounded-lg px-4 py-3 text-xs text-[#713F12] leading-relaxed`}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#CA8A04] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>
                  <strong className="uppercase tracking-wide">Información de servicio · </strong>
                  {data.tipo === 'recogidas'
                    ? 'Los horarios de recogida son referenciales y pueden presentar ajustes menores según el tránsito. Ante cualquier consulta, contacte a nuestra central de operaciones.'
                    : 'Los horarios de zarpe pueden ajustarse según la operación del terminal. Ante cualquier cambio, coordine directamente con nuestra central de operaciones.'}
                </p>
                {computed.nota_dia_siguiente && (
                  <p className="text-[11px] font-semibold text-[#854D0E]">
                    {computed.nota_dia_siguiente}
                  </p>
                )}
              </div>
            </div>
          </div>

          {data.tipo === 'recogidas' && computed.tiene_salidas_distintas && (
            <div className="bg-white border border-[#DCE3EE] rounded-lg px-4 py-3 flex items-center gap-2.5 text-xs text-[#334155]">
              <span className="w-4 h-4 rounded-xs bg-[#FEF3C7] border border-[#D97706] shrink-0 inline-block" />
              <span className="font-medium">Salida en horario distinto al del bloque</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
