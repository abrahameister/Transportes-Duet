import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../context/AppContext';
import { useToast } from '../ui/Toast';
import type { ClienteCorporativo } from '../../types';
import { Building2, DollarSign, Plus, X, CheckCircle2, Mail, Loader2, Copy } from 'lucide-react';

export const ClientesTarifacionView: React.FC = () => {
  const { clientes, agregarCliente, actualizarCliente } = useApp();
  const toast = useToast();
  const [selectedClienteForTariffs, setSelectedClienteForTariffs] = useState<ClienteCorporativo | null>(null);
  const [showClienteModal, setShowClienteModal] = useState<boolean>(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);

  // States para edición rápida de tarifas y configuración de programación del cliente ($ CLP)
  const [tarifaKm, setTarifaKm] = useState<number>(0);
  const [tarifaMinima, setTarifaMinima] = useState<number>(0);
  const [rutasFijas, setRutasFijas] = useState<{ nombre: string; precio: number }[]>([]);
  const [emailsNotificacion, setEmailsNotificacion] = useState<string[]>([]);
  const [nuevoEmailNotif, setNuevoEmailNotif] = useState<string>('');
  const [permiteCargaRolB2b, setPermiteCargaRolB2b] = useState<boolean>(false);

  const clientesTenant = clientes;

  // Form states para alta de nuevo cliente B2B
  const [nombreCorporativo, setNombreCorporativo] = useState('');
  const [rut, setRut] = useState('');
  const [direccion, setDireccion] = useState('');
  const [contactoNombre, setContactoNombre] = useState('');
  const [contactoEmail, setContactoEmail] = useState('');

  const handleAddNuevaRuta = () => {
    if (!selectedClienteForTariffs) return;
    const newRoute = {
      id: `rf-${Date.now()}`,
      nombre: 'Nueva Ruta Corporativa (Concepción ➔ Planta Industrial)',
      origen: 'Centro Concepción / Plaza Independencia',
      destino: 'Planta Industrial',
      precioClp: 22000
    };
    const updated = {
      ...selectedClienteForTariffs,
      tarifario: {
        ...selectedClienteForTariffs.tarifario,
        rutasFijas: [...selectedClienteForTariffs.tarifario.rutasFijas, newRoute]
      }
    };
    setSelectedClienteForTariffs(updated);
    setRutasFijas([...rutasFijas, { nombre: newRoute.nombre, precio: newRoute.precioClp }]);
  };

  const handleOpenTariffDrawer = (cl: ClienteCorporativo) => {
    setSelectedClienteForTariffs(cl);
    setTarifaKm(cl.tarifario.tarifaPorKm);
    setTarifaMinima(cl.tarifario.tarifaMinima);
    setRutasFijas(cl.tarifario.rutasFijas.map(rf => ({ nombre: rf.nombre, precio: rf.precioClp })));
    const existingEmails: string[] = Array.isArray(cl.emailsNotificacion)
      ? cl.emailsNotificacion
      : Array.isArray(cl.emails_notificacion)
        ? cl.emails_notificacion
        : [];
    setEmailsNotificacion(existingEmails);
    setNuevoEmailNotif('');
    setPermiteCargaRolB2b(Boolean(cl.permiteCargaRolB2b ?? cl.permite_carga_rol_b2b));
  };

  const handleAddEmailNotif = () => {
    const clean = nuevoEmailNotif.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      toast.warning('Ingresa un correo electrónico válido.', 'Correo Inválido');
      return;
    }
    if (!emailsNotificacion.includes(clean)) {
      setEmailsNotificacion(prev => [...prev, clean]);
    }
    setNuevoEmailNotif('');
  };

  const handleSaveTarifas = () => {
    if (!selectedClienteForTariffs) return;
    const updatedTarifario = {
      ...selectedClienteForTariffs.tarifario,
      tarifaPorKm: Number(tarifaKm),
      tarifaMinima: Number(tarifaMinima),
      rutasFijas: selectedClienteForTariffs.tarifario.rutasFijas.map((rf, idx) => ({
        ...rf,
        nombre: rutasFijas[idx]?.nombre || rf.nombre,
        precioClp: Number(rutasFijas[idx]?.precio ?? rf.precioClp)
      }))
    };

    actualizarCliente(selectedClienteForTariffs.id, {
      tarifario: updatedTarifario,
      emailsNotificacion,
      emails_notificacion: emailsNotificacion,
      permiteCargaRolB2b,
      permite_carga_rol_b2b: permiteCargaRolB2b
    });
    setActionMsg(`Configuración y tarifas de "${selectedClienteForTariffs.nombreCorporativo}" actualizadas.`);
    setSelectedClienteForTariffs(null);
    setTimeout(() => setActionMsg(null), 4000);
  };

  const handleSaveNuevoCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactoEmail) {
      toast.warning('Debes proporcionar un email de contacto para enviar la invitación B2B.', 'Email Requerido');
      return;
    }
    
    // 1. Insert in clientes_corporativos
    const { data: clienteData, error: clienteError } = await supabase.from('clientes_corporativos').insert([{
      nombre_corporativo: nombreCorporativo,
      rut_identificador: rut,
      direccion_fiscal: direccion,
      contacto_nombre: contactoNombre,
      contacto_email: contactoEmail,
      contacto_telefono: ''
    }]).select().single();

    if (clienteError) {
      console.error(clienteError);
      toast.error('Error creando empresa en base de datos: ' + clienteError.message, 'Fallo de Registro');
      return;
    }

    toast.success(`Empresa ${nombreCorporativo} creada exitosamente.`, 'Cliente Registrado');

    // Actualizamos la UI local
    agregarCliente({
      id: clienteData.id,
      nombreCorporativo: clienteData.nombre_corporativo,
      rutIdentificador: clienteData.rut_identificador,
      direccionFiscal: clienteData.direccion_fiscal,
      contactoNombre: clienteData.contacto_nombre,
      contactoEmail: clienteData.contacto_email,
      contactoTelefono: clienteData.contacto_telefono,
      tarifario: {
        tarifaPorKm: 1800, tarifaMinima: 12000, tiempoEsperaPorHora: 15000, rutasFijas: []
      }
    });
    
    setShowClienteModal(false);
  };

  const handleInviteClient = async (cl: ClienteCorporativo) => {
    if (!cl.contactoEmail) {
      toast.warning('Esta empresa no tiene un correo electrónico configurado.', 'Email No Configurado');
      return;
    }
    
    setInvitingId(cl.id);
    
    const { data, error: edgeError } = await supabase.functions.invoke('invite-b2b', {
      body: { 
        email: cl.contactoEmail, 
        fullName: cl.contactoNombre || cl.nombreCorporativo, 
        cliente_corporativo_id: cl.id,
        redirectTo: window.location.origin + '/reset-password'
      }
    });

    setInvitingId(null);

    if (edgeError) {
      console.error('Error invocando invite-b2b:', edgeError);
      
      // Extraer mensaje legible del error del SDK de Supabase Functions.
      // FunctionsHttpError expone el body en edgeError.context (Response object).
      let realErrorMessage = 'Error desconocido al invocar la función.';
      try {
        if (typeof edgeError.message === 'string' && edgeError.message && edgeError.message !== '[object Object]') {
          realErrorMessage = edgeError.message;
        } else if (edgeError.context && typeof edgeError.context.json === 'function') {
          const errorBody = await edgeError.context.json();
          realErrorMessage = errorBody?.error || errorBody?.message || JSON.stringify(errorBody);
        } else if (edgeError.context && typeof edgeError.context.text === 'function') {
          realErrorMessage = await edgeError.context.text();
        } else {
          realErrorMessage = JSON.stringify(edgeError);
        }
      } catch (_parseErr) {
        realErrorMessage = String(edgeError?.message ?? edgeError);
      }
      
      toast.error('Error al enviar invitación: ' + realErrorMessage, 'Fallo de Invitación');
    } else {
      actualizarCliente(cl.id, { invitacionEnviada: true });
      if (data?.actionLink) {
        try {
          await navigator.clipboard.writeText(data.actionLink);
          toast.success(`¡Invitación procesada! Enlace de acceso directo copiado al portapapeles para ${cl.contactoEmail}.`, 'Acceso B2B Listo');
        } catch (_) {
          toast.success(`¡Invitación procesada exitosamente para ${cl.contactoEmail}!`, 'Invitación Exitosa');
        }
      } else {
        toast.success(`¡Invitación enviada con éxito a ${cl.contactoEmail}!`, 'Invitación Enviada');
      }
    }
  };

  return (
    <div className="space-y-4">
      {actionMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between">
          <span className="flex items-center"><CheckCircle2 className="w-4 h-4 mr-2" /> {actionMsg}</span>
        </div>
      )}

      {/* Header y Control B2B */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-[#212A38] pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center">
            <Building2 className="w-4 h-4 mr-1.5 text-blue-500" />
            Clientes y Tarifas
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">Administración de tarifas base, costo por kilómetro y rutas fijas por cliente.</p>
        </div>
        <button
          onClick={() => setShowClienteModal(true)}
          className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors flex items-center space-x-1.5 shadow-sm"
        >
          <Plus className="w-3.5 h-3.5 mr-1" />
          <span>Nuevo Cliente</span>
        </button>
      </div>

      {/* Tabla de Clientes B2B */}
      <div className="enterprise-card overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-[#0D1117] text-slate-500 dark:text-slate-400 uppercase font-semibold border-b border-slate-200 dark:border-[#212A38]">
            <tr>
              <th className="py-3 px-4">Empresa / Cliente</th>
              <th className="py-3 px-4">RUT</th>
              <th className="py-3 px-4">Contacto</th>
              <th className="py-3 px-4 font-mono">Tarifa / Km</th>
              <th className="py-3 px-4 font-mono">Rutas Fijas</th>
              <th className="py-3 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-[#212A38] text-slate-700 dark:text-gray-300">
            {clientesTenant.map((cl) => (
              <tr key={cl.id} className="hover:bg-slate-50 dark:hover:bg-[#1C2533] transition-colors">
                <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                  <div>{cl.nombreCorporativo}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">{cl.direccionFiscal}</div>
                </td>
                <td className="py-3.5 px-4 font-mono font-medium text-slate-800 dark:text-gray-300">{cl.rutIdentificador}</td>
                <td className="py-3.5 px-4">
                  <div className="font-medium text-slate-800 dark:text-gray-200">{cl.contactoNombre}</div>
                  <div className="text-slate-500 dark:text-slate-400 text-[11px]">{cl.contactoEmail}</div>
                </td>
                <td className="py-3.5 px-4 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {cl.tarifario?.tarifaPorKm ? `$${cl.tarifario.tarifaPorKm.toLocaleString('es-CL')} CLP / km` : 'Tarifa base'}
                </td>
                <td className="py-3.5 px-4 font-mono">
                  <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-[#212A38] text-slate-800 dark:text-gray-300 text-[11px] font-semibold">
                    {cl.tarifario?.rutasFijas?.length || 0} rutas configuradas
                  </span>
                </td>
                <td className="py-3.5 px-4 text-right flex items-center justify-end space-x-2">
                  <button
                    onClick={() => {
                      if (cl.invitacionEnviada) {
                        const confirm = window.confirm('Este cliente ya fue notificado. ¿Deseas reenviar la invitación? (Se enviará un correo de recuperación de contraseña como recordatorio).');
                        if (!confirm) return;
                      }
                      handleInviteClient(cl);
                    }}
                    disabled={invitingId === cl.id}
                    title={cl.invitacionEnviada ? "Invitación enviada. Reenviar correo" : "Enviar invitación al cliente"}
                    className={`px-2.5 py-1.5 rounded text-xs font-semibold transition-colors inline-flex items-center space-x-1 border ${
                      cl.invitacionEnviada 
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800' 
                        : 'bg-blue-50 text-blue-600 hover:bg-blue-100 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800'
                    }`}
                  >
                    {invitingId === cl.id ? (
                      <Loader2 className="w-3.5 h-3.5 mr-0.5 animate-spin" />
                    ) : cl.invitacionEnviada ? (
                      <CheckCircle2 className="w-3.5 h-3.5 mr-0.5" />
                    ) : (
                      <Mail className="w-3.5 h-3.5 mr-0.5" />
                    )}
                    <span>{cl.invitacionEnviada ? 'Notificado' : 'Notificar'}</span>
                  </button>

                  <button
                    onClick={() => handleOpenTariffDrawer(cl)}
                    className="px-3 py-1.5 rounded bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-semibold shadow-sm transition-colors inline-flex items-center space-x-1"
                  >
                    <DollarSign className="w-3.5 h-3.5 mr-0.5" />
                    <span>Editar Tarifas</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* DRAWER MODAL DE TARIFARIO B2B CUSTOM */}
      {selectedClienteForTariffs && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex justify-end">
          <div className="w-full sm:w-2/3 lg:w-1/2 bg-white dark:bg-[#161D27] h-full shadow-2xl flex flex-col border-l border-slate-200 dark:border-[#212A38] animate-in slide-in-from-right duration-200">
            
            <div className="p-5 border-b border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117] flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider block">Tarifas del Cliente</span>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">{selectedClienteForTariffs.nombreCorporativo}</h3>
              </div>
              <button onClick={() => setSelectedClienteForTariffs(null)} className="text-slate-400 hover:text-slate-600 dark:hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="space-y-4">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider border-b border-slate-200 dark:border-[#212A38] pb-2">
                  Tarifas Generales ($ CLP)
                </h4>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">Tarifa por Kilómetro:</label>
                    <input
                      type="number"
                      step="50"
                      value={tarifaKm}
                      onChange={(e) => setTarifaKm(Number(e.target.value))}
                      className="enterprise-input w-full font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm"
                    />
                    <span className="text-[11px] text-slate-400 block mt-1">Para viajes con cobro por distancia.</span>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">Tarifa Mínima por Viaje:</label>
                    <input
                      type="number"
                      step="500"
                      value={tarifaMinima}
                      onChange={(e) => setTarifaMinima(Number(e.target.value))}
                      className="enterprise-input w-full font-mono font-bold text-slate-800 dark:text-white text-sm"
                    />
                    <span className="text-[11px] text-slate-400 block mt-1">Monto mínimo por servicio.</span>
                  </div>
                </div>
              </div>

              <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-[#212A38]">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Correos de Programación (Recogidas & Zarpes)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Correos corporativos del cliente que recibirán los tableros diarios de Recogidas y Zarpes vía Resend.
                </p>

                <div className="flex gap-2">
                  <input
                    type="email"
                    value={nuevoEmailNotif}
                    onChange={e => setNuevoEmailNotif(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddEmailNotif();
                      }
                    }}
                    placeholder="operaciones@acciona.cl"
                    className="enterprise-input flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddEmailNotif}
                    className="px-3 py-1.5 rounded bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Agregar
                  </button>
                </div>

                {emailsNotificacion.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {emailsNotificacion.map(em => (
                      <span
                        key={em}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 text-xs font-medium"
                      >
                        <span>{em}</span>
                        <button
                          type="button"
                          onClick={() => setEmailsNotificacion(prev => prev.filter(item => item !== em))}
                          className="text-teal-600 hover:text-red-500 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] italic text-slate-400">
                    Sin correos adicionales configurados (se usará el correo de contacto principal si aplica).
                  </p>
                )}

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permiteCargaRolB2b}
                    onChange={e => setPermiteCargaRolB2b(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Permitir que el cliente cargue su propio Rol Excel
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Desactívalo mientras Neira Transportes cargue la planilla; actívalo cuando traspasen la carga al cliente.
                    </div>
                  </div>
                </label>
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#212A38] pb-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                    Rutas Fijas
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddNuevaRuta}
                    className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] flex items-center space-x-1 shadow-xs transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Añadir Ruta</span>
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Precios acordados por trayecto específico.
                </p>

                <div className="space-y-2.5">
                  {selectedClienteForTariffs.tarifario.rutasFijas.map((rf, index) => (
                    <div key={rf.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-[#212A38] bg-slate-50/70 dark:bg-[#0D1117]/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex-1 space-y-1">
                        <input
                          type="text"
                          value={rutasFijas[index]?.nombre ?? rf.nombre}
                          onChange={(e) => {
                            const newVals = [...rutasFijas];
                            newVals[index] = { nombre: e.target.value, precio: newVals[index]?.precio ?? rf.precioClp };
                            setRutasFijas(newVals);
                          }}
                          className="enterprise-input w-full font-bold text-xs bg-white dark:bg-[#161D27]"
                          placeholder="Nombre de la ruta..."
                        />
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate px-1">{rf.origen} ➔ {rf.destino}</div>
                      </div>
                      <div className="flex items-center space-x-1.5 shrink-0 sm:self-center">
                        <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-400">$</span>
                        <input
                          type="number"
                          step="500"
                          value={rutasFijas[index]?.precio ?? rf.precioClp}
                          onChange={(e) => {
                            const newVals = [...rutasFijas];
                            newVals[index] = { nombre: newVals[index]?.nombre ?? rf.nombre, precio: Number(e.target.value) };
                            setRutasFijas(newVals);
                          }}
                          className="enterprise-input w-28 text-right font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400 bg-white dark:bg-[#161D27]"
                        />
                        <span className="text-[11px] font-mono text-slate-400">CLP</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-[#212A38] bg-slate-50 dark:bg-[#0D1117] flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">Las tarifas se aplicarán a los nuevos servicios.</span>
              <div className="space-x-2">
                <button type="button" onClick={() => setSelectedClienteForTariffs(null)} className="px-4 py-2 rounded text-xs border border-slate-300 dark:border-[#303B4E] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#212A38]">Cancelar</button>
                <button type="button" onClick={handleSaveTarifas} className="px-5 py-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm">Guardar Tarifas</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL NUEVO CLIENTE */}
      {showClienteModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="enterprise-card p-6 max-w-md w-full space-y-4 animate-in zoom-in-95">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Nuevo Cliente</h3>
            <form onSubmit={handleSaveNuevoCliente} className="space-y-3.5">
              <div className="pt-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">Nombre de Empresa (*):</label>
                <input type="text" value={nombreCorporativo} onChange={(e) => setNombreCorporativo(e.target.value)} placeholder="Ej. Forestal Arauco S.A." required className="enterprise-input w-full text-xs" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">RUT (*):</label>
                <input type="text" value={rut} onChange={(e) => setRut(e.target.value)} placeholder="76.012.345-0" required className="enterprise-input w-full text-xs font-mono uppercase" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">Dirección (*):</label>
                <input type="text" value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Parque Industrial Escuadrón, Coronel" required className="enterprise-input w-full text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">Nombre Contacto (*):</label>
                  <input type="text" value={contactoNombre} onChange={(e) => setContactoNombre(e.target.value)} placeholder="Gonzalo Sepúlveda" required className="enterprise-input w-full text-xs" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-1">Email de Contacto (*):</label>
                  <input type="email" value={contactoEmail} onChange={(e) => setContactoEmail(e.target.value)} placeholder="contacto@empresa.cl" required className="enterprise-input w-full text-xs" />
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-200 dark:border-[#212A38]">
                <button type="button" onClick={() => setShowClienteModal(false)} className="px-3 py-1.5 rounded text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm">Guardar Cliente</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
