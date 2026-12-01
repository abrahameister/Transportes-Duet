export type BoardType = 'recogidas' | 'zarpes';

export interface BoardPassengerRow {
  viaje_pasajero_id?: string;
  pasajero_id: string;
  turno_id?: string | null;
  orden: number;
  nombre: string;
  area?: string | null;
  comuna?: string | null;
  direccion?: string | null;
  hora_recogida: string | null; // HH:MM
  hora_salida: string | null; // HH:MM o null => "Por confirmar"
  salida_dia_siguiente: boolean;
  estado_abordaje?: string;
}

export interface BoardMovil {
  viaje_id?: string;
  estado?: string;
  publicado_cliente?: boolean;
  etiqueta_movil: string;
  orden_movil: number;
  hora_ingreso?: string | null;
  hora_llegada_estimada?: string | null;
  hora_zarpe?: string | null;
  conductor_id?: string | null;
  conductor_nombre?: string | null;
  vehiculo_id?: string | null;
  vehiculo_patente?: string | null;
  pasajeros: BoardPassengerRow[];
}

export interface DailyScheduleBoardData {
  cliente_id: string;
  cliente_nombre: string;
  emails_notificacion: string[];
  config_programacion?: Record<string, unknown>;
  sede_nombre: string;
  fecha: string; // YYYY-MM-DD
  tipo: BoardType;
  nota_programacion?: string | null;
  publicado_cliente: boolean;
  viajes: BoardMovil[];
}

export interface ComputedPassengerRow extends BoardPassengerRow {
  salida_label: string; // "14:00", "01:00*", "Por confirmar"
  salida_distinta_mayoria: boolean;
}

export interface ComputedMovil extends Omit<BoardMovil, 'pasajeros'> {
  pasajeros: ComputedPassengerRow[];
}

export interface ComputedScheduleBlock {
  hora_bloque: string; // "05:00" para recogidas, "14:00" para zarpes
  salida_dia_siguiente_bloque: boolean;
  llegadas_resumen: string; // "04:55 / 05:05" o "12:55"
  mayoria_salida: string | null; // ej. "14:00"
  moviles: ComputedMovil[];
}

export interface ComputedScheduleBoard {
  titulo: string;
  subtitulo: string;
  fecha_formateada: string;
  nota_dia_siguiente: string | null; // "* Corresponde al lunes 30/11."
  tiene_salidas_distintas: boolean;
  bloques: ComputedScheduleBlock[];
}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

export function formatTimeShort(hhmm?: string | null): string | null {
  if (!hhmm) return null;
  const clean = hhmm.trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function formatSpanishDateHeader(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = DIAS_SEMANA[date.getUTCDay()];
  return `${dow} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function formatNextDayFootnote(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '* Corresponde al día siguiente.';
  const next = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0));
  const dow = DIAS_SEMANA[next.getUTCDay()].toLowerCase();
  const dd = String(next.getUTCDate()).padStart(2, '0');
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0');
  return `* Corresponde al ${dow} ${dd}/${mm}.`;
}

export function getSpanishMonthName(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  const m = parts[1];
  if (!m || m < 1 || m > 12) return '';
  return MESES[m - 1];
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Calcula la moda (hora de salida más frecuente) dentro de un bloque de ingreso.
 * Ignora valores nulos ("Por confirmar"). Retorna null si no hay mayoría clara (<= 1 valor distinto o empate sin mayoría).
 */
export function computeMajorityExitTime(passengers: Array<{ hora_salida: string | null; salida_dia_siguiente: boolean }>): string | null {
  const counts = new Map<string, number>();
  let totalValid = 0;

  for (const p of passengers) {
    const t = formatTimeShort(p.hora_salida);
    if (!t) continue;
    const key = p.salida_dia_siguiente ? `${t}*` : t;
    counts.set(key, (counts.get(key) || 0) + 1);
    totalValid++;
  }

  if (totalValid === 0 || counts.size <= 1) {
    // Si todos tienen la misma hora de salida, no hay excepciones que resaltar
    return counts.size === 1 ? [...counts.keys()][0] : null;
  }

  let topKey: string | null = null;
  let topCount = 0;
  let tied = false;

  for (const [key, count] of counts.entries()) {
    if (count > topCount) {
      topKey = key;
      topCount = count;
      tied = false;
    } else if (count === topCount) {
      tied = true;
    }
  }

  return tied ? null : topKey;
}

/**
 * Transforma los viajes planos del backend en la estructura lista para renderizar
 * tanto la vista React (Portal Cliente / Admin) como el correo HTML vía Resend.
 */
export function buildComputedScheduleBoard(data: DailyScheduleBoardData): ComputedScheduleBoard {
  const blocksMap = new Map<string, BoardMovil[]>();

  for (const movil of data.viajes || []) {
    const rawBlockTime =
      data.tipo === 'recogidas'
        ? formatTimeShort(movil.hora_ingreso) || '00:00'
        : formatTimeShort(movil.hora_zarpe) || '00:00';

    // Para zarpes, separar bloques post-medianoche (ej. 00:00*, 01:00*) ordenados al final del dia
    const isNextDayBlock =
      data.tipo === 'zarpes' &&
      (movil.pasajeros.some(p => p.salida_dia_siguiente) || timeToMinutes(rawBlockTime) < 360);

    const blockKey = isNextDayBlock ? `2_${rawBlockTime}` : `1_${rawBlockTime}`;
    const existing = blocksMap.get(blockKey) || [];
    existing.push(movil);
    blocksMap.set(blockKey, existing);
  }

  const sortedKeys = [...blocksMap.keys()].sort((a, b) => a.localeCompare(b));
  let hasNextDayExit = false;
  let tieneSalidasDistintas = false;

  const bloques: ComputedScheduleBlock[] = sortedKeys.map(key => {
    const [orderPrefix, horaBloque] = key.split('_');
    const isNextDayBlock = orderPrefix === '2';
    const movilesRaw = (blocksMap.get(key) || []).sort((a, b) => (a.orden_movil || 1) - (b.orden_movil || 1));

    const allBlockPassengers = movilesRaw.flatMap(m => m.pasajeros || []);
    const mayoriaSalida = data.tipo === 'recogidas' ? computeMajorityExitTime(allBlockPassengers) : null;

    const llegadasUnicas: string[] = [];
    for (const m of movilesRaw) {
      const ll = formatTimeShort(m.hora_llegada_estimada);
      if (ll && !llegadasUnicas.includes(ll)) {
        llegadasUnicas.push(ll);
      }
    }

    const moviles: ComputedMovil[] = movilesRaw.map(m => {
      const pasajerosOrdenados = [...(m.pasajeros || [])]
        .sort((a, b) => (a.orden || 999) - (b.orden || 999))
        .map((p, idx): ComputedPassengerRow => {
          const horaSalidaShort = formatTimeShort(p.hora_salida);
          const isNextDay = Boolean(p.salida_dia_siguiente) || (data.tipo === 'zarpes' && isNextDayBlock);
          if (isNextDay && (horaSalidaShort || data.tipo === 'zarpes')) {
            hasNextDayExit = true;
          }

          const salidaLabel = horaSalidaShort
            ? `${horaSalidaShort}${isNextDay ? '*' : ''}`
            : 'Por confirmar';

          const isDifferent =
            data.tipo === 'recogidas' &&
            Boolean(mayoriaSalida) &&
            Boolean(horaSalidaShort) &&
            salidaLabel !== mayoriaSalida;

          if (isDifferent) {
            tieneSalidasDistintas = true;
          }

          return {
            ...p,
            orden: idx + 1,
            hora_recogida: formatTimeShort(p.hora_recogida),
            hora_salida: horaSalidaShort,
            salida_dia_siguiente: isNextDay,
            salida_label: salidaLabel,
            salida_distinta_mayoria: isDifferent
          };
        });

      return {
        ...m,
        hora_ingreso: formatTimeShort(m.hora_ingreso),
        hora_llegada_estimada: formatTimeShort(m.hora_llegada_estimada),
        hora_zarpe: formatTimeShort(m.hora_zarpe),
        pasajeros: pasajerosOrdenados
      };
    });

    return {
      hora_bloque: horaBloque,
      salida_dia_siguiente_bloque: isNextDayBlock,
      llegadas_resumen: llegadasUnicas.join(' / '),
      mayoria_salida: mayoriaSalida,
      moviles
    };
  });

  const sedeUpper = (data.sede_nombre || 'AEROPUERTO').toUpperCase();
  const titulo =
    data.tipo === 'recogidas'
      ? `INGRESOS AL ${sedeUpper} – HORAS DE RECOGIDA`
      : `SALIDAS DEL ${sedeUpper} – ZARPES`;

  const fechaFormateada = formatSpanishDateHeader(data.fecha);
  const mesNombre = getSpanishMonthName(data.fecha);
  const notaDefault =
    data.tipo === 'recogidas'
      ? `Hora de salida según rol de turnos ${mesNombre}`.trim()
      : `Horarios de zarpe según rol de turnos ${mesNombre}`.trim();

  const subtitulo = `${fechaFormateada} · ${data.nota_programacion?.trim() || notaDefault}`;

  return {
    titulo,
    subtitulo,
    fecha_formateada: fechaFormateada,
    nota_dia_siguiente: hasNextDayExit ? formatNextDayFootnote(data.fecha) : null,
    tiene_salidas_distintas: tieneSalidasDistintas,
    bloques
  };
}

/**
 * Sugiere horarios de recogida hacia atrás a partir de la hora de ingreso al turno.
 * Por defecto: llegada 5 minutos antes del ingreso, último pasajero 12 min antes de llegar,
 * y cada pasajero anterior separado por `stepMinutes` (default 8 min).
 */
export function suggestPickupTimesForMovil(
  horaIngreso: string,
  passengerCount: number,
  options?: { arrivalBufferMin?: number; lastStopBufferMin?: number; stepMinutes?: number }
): { hora_llegada_estimada: string; horas_recogida: string[] } {
  const arrivalBuffer = options?.arrivalBufferMin ?? 5;
  const lastStopBuffer = options?.lastStopBufferMin ?? 12;
  const step = options?.stepMinutes ?? 8;

  const ingresoMin = timeToMinutes(horaIngreso);
  const llegadaMin = ingresoMin - arrivalBuffer;
  const horas_recogida: string[] = [];

  for (let i = 0; i < passengerCount; i++) {
    const stepsFromLast = passengerCount - 1 - i;
    const pickupMin = llegadaMin - lastStopBuffer - stepsFromLast * step;
    horas_recogida.push(minutesToTime(pickupMin));
  }

  return {
    hora_llegada_estimada: minutesToTime(llegadaMin),
    horas_recogida
  };
}

export interface DailyShiftInput {
  turno_id: string;
  pasajero_id: string;
  nombre: string;
  area?: string | null;
  comuna?: string | null;
  direccion?: string | null;
  hora_entrada: string; // HH:MM
  hora_salida: string | null; // HH:MM | null
  salida_dia_siguiente: boolean;
  requiere_transporte?: boolean; // Fijo del pasajero (Nómina)
  usa_movilizacion?: boolean; // Puntual de ese día (Turnos Cargados)
  fuera_radio?: boolean; // Marcado fuera de radio en Nómina o comuna fuera de radio
}

export type CorridorKey = 'SAN_PEDRO_CCP' | 'THNO_HLPN' | 'FUERA_RADIO' | 'OTROS';

export interface CorridorClassification {
  key: CorridorKey;
  label: string;
  corridorPriority: number;
  /** Orden geográfico hacia el Aeropuerto de Concepción (menor = más lejano, se recoge primero) */
  stopOrder: number;
  outOfRadius?: boolean;
}

function normalizeGeoText(text?: string | null): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isComunaFueraDeRadio(comuna?: string | null, direccion?: string | null): boolean {
  const com = normalizeGeoText(comuna);
  const full = `${com} ${normalizeGeoText(direccion)}`.trim();
  return /\bchiguayante\b/.test(com || full);
}

/**
 * Clasifica a un pasajero en los corredores operacionales del Gran Concepción
 * hacia el Aeropuerto Carriel Sur (Concepción):
 *  - SAN PEDRO - CCP: San Pedro de la Paz -> Concepción (y sectores conectados dentro de radio)
 *  - THNO - HLPN: Talcahuano -> Hualpén
 *  - FUERA DE RADIO: Chiguayante (excluido de generación automática)
 *  - SIN SECTOR: sin comuna o fuera de los corredores habituales
 */
export function classifyConcepcionCorridor(
  comuna?: string | null,
  direccion?: string | null
): CorridorClassification {
  const com = normalizeGeoText(comuna);
  const full = `${com} ${normalizeGeoText(direccion)}`.trim();

  // 0. Comunas fuera de radio operacional (Chiguayante)
  if (isComunaFueraDeRadio(comuna, direccion)) {
    return {
      key: 'FUERA_RADIO',
      label: 'FUERA DE RADIO',
      corridorPriority: 99,
      stopOrder: 99,
      outOfRadius: true
    };
  }

  // 1. Corredor THNO - HLPN (progresión geográfica: extremo Talcahuano -> Centro/Higueras -> Hualpén -> Brisas del Sol -> Aeropuerto)
  if (/\b(tumbes|los cerros|centinela|san vicente|gaete)\b/.test(full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 12 };
  }
  if (/\b(brisas del sol|el trebol|autopista)\b/.test(full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 44 };
  }
  if (/\b(salinas|denavi|las higueras|higueras|medio camino)\b/.test(full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 20 };
  }
  if (/\b(diego portales|perales|las canchas|villa san martin)\b/.test(full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 26 };
  }
  if (/\b(talcahuano|thno)\b/.test(com || full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 22 };
  }
  if (/\b(penuelas|lan c|4 esquinas|cuatro esquinas)\b/.test(full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 36 };
  }
  if (/\b(hualpen|hlpn)\b/.test(com || full)) {
    return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 34 };
  }

  // 2. Corredor SAN PEDRO - CCP (progresión geográfica: Lota/Coronel -> San Pedro Sur -> San Pedro Centro -> Concepción Sur/Centro -> Barrio Norte/Lagos de Chile -> Lomas -> Aeropuerto)
  if (/\blota\b/.test(com || full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 10 };
  }
  if (/\bcoronel\b/.test(com || full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 14 };
  }
  if (/\b(lomas coloradas|boca sur|michaihue)\b/.test(full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 18 };
  }
  if (
    /\b(san pedro|candelaria|andalue|huertos familiares|villa spring|brisas de san pedro|san pedro de la paz)\b/.test(
      com || full
    )
  ) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 22 };
  }
  if (/\bhualqui\b/.test(com || full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 25 };
  }
  if (/\b(lomas de san andres|lomas de san sebastian|lomas de san)\b/.test(full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 46 };
  }
  if (/\b(barrio norte|lorenzo arenas|lagos de chile|tucapel bajo|valle escondido)\b/.test(full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 40 };
  }
  if (/\b(pedro de valdivia|lonco|aguitas)\b/.test(full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 28 };
  }
  if (/\b(nonguen|collao|palomares|concepcion|ccp)\b/.test(com || full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 34 };
  }
  if (/\btome\b/.test(com || full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 42 };
  }
  if (/\b(penco|lirquen)\b/.test(com || full)) {
    return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 45 };
  }

  // Fallback: si no se detectó en comuna, revisar texto completo de dirección
  if (com) {
    if (/\b(talcahuano|thno)\b/.test(full)) {
      return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 20 };
    }
    if (/\b(hualpen|hlpn)\b/.test(full)) {
      return { key: 'THNO_HLPN', label: 'THNO - HLPN', corridorPriority: 2, stopOrder: 35 };
    }
    if (/\b(san pedro|concepcion|penco|coronel|tome|hualqui|lota)\b/.test(full)) {
      return { key: 'SAN_PEDRO_CCP', label: 'SAN PEDRO - CCP', corridorPriority: 1, stopOrder: 35 };
    }
  }

  return { key: 'OTROS', label: 'SIN SECTOR', corridorPriority: 3, stopOrder: 99 };
}

/**
 * Construye una propuesta inicial de bloques/móviles para un día dado
 * a partir de los turnos importados del rol de Acciona, agrupando por corredor
 * geográfico (SAN PEDRO - CCP vs THNO - HLPN) y ordenando paradas hacia/desde el Aeropuerto.
 * Excluye automáticamente pasajeros sin transporte, excluidos por el día o fuera de radio (ej. Chiguayante).
 */
export function buildSuggestedDailyBlocks(
  shifts: DailyShiftInput[],
  tipo: BoardType,
  maxPaxPerMovil = 7
): Array<{ hora_bloque: string; moviles: BoardMovil[] }> {
  const activeShifts = shifts.filter(
    s =>
      s.requiere_transporte !== false &&
      s.usa_movilizacion !== false &&
      s.fuera_radio !== true &&
      !isComunaFueraDeRadio(s.comuna, s.direccion)
  );
  const grouped = new Map<string, DailyShiftInput[]>();

  for (const s of activeShifts) {
    const horaKey =
      tipo === 'recogidas'
        ? formatTimeShort(s.hora_entrada)
        : formatTimeShort(s.hora_salida);
    if (!horaKey) continue; // En zarpes, turnos con salida "Por confirmar" quedan aparte hasta asignarse

    const prefix = tipo === 'zarpes' && (s.salida_dia_siguiente || timeToMinutes(horaKey) < 360) ? '2_' : '1_';
    const key = `${prefix}${horaKey}`;
    const list = grouped.get(key) || [];
    list.push(s);
    grouped.set(key, list);
  }

  const sortedKeys = [...grouped.keys()].sort((a, b) => a.localeCompare(b));
  const capacity = Math.max(1, maxPaxPerMovil);

  return sortedKeys.map(key => {
    const [, horaBloque] = key.split('_');
    const rawItems = grouped.get(key) || [];

    // Agrupar dentro del bloque horario por corredor geográfico
    const corridorBuckets = new Map<
      CorridorKey,
      { label: string; priority: number; items: Array<{ shift: DailyShiftInput; stopOrder: number }> }
    >();

    for (const shift of rawItems) {
      const geo = classifyConcepcionCorridor(shift.comuna, shift.direccion);
      const bucket = corridorBuckets.get(geo.key) || {
        label: geo.label,
        priority: geo.corridorPriority,
        items: []
      };
      bucket.items.push({ shift, stopOrder: geo.stopOrder });
      corridorBuckets.set(geo.key, bucket);
    }

    const orderedCorridors = [...corridorBuckets.values()].sort(
      (a, b) => a.priority - b.priority
    );

    const sortGeoItems = (items: Array<{ shift: DailyShiftInput; stopOrder: number }>) =>
      [...items].sort((a, b) => {
        const diff =
          tipo === 'recogidas' ? a.stopOrder - b.stopOrder : b.stopOrder - a.stopOrder;
        if (diff !== 0) return diff;
        const comCmp = (a.shift.comuna || '').localeCompare(b.shift.comuna || '');
        if (comCmp !== 0) return comCmp;
        return a.shift.nombre.localeCompare(b.shift.nombre);
      });

    // Grupos de móviles antes de numerar: { labels: Set<string>, items }
    const plannedGroups: Array<{
      labels: Set<string>;
      items: Array<{ shift: DailyShiftInput; stopOrder: number }>;
    }> = [];

    // Regla A: Si TODOS los pasajeros del bloque caben en 1 solo móvil (<= capacity), consolidar en 1 móvil
    if (rawItems.length <= capacity) {
      const allItems = orderedCorridors.flatMap(c => c.items);
      const allLabels = new Set(orderedCorridors.map(c => c.label));
      plannedGroups.push({ labels: allLabels, items: sortGeoItems(allItems) });
    } else {
      // Regla B: Dividir cada corredor de forma EQUITATIVA (ej. 8 pax con cap 7 => 4 y 4, no 7 y 1)
      for (const corridor of orderedCorridors) {
        const sortedItems = sortGeoItems(corridor.items);
        const numMoviles = Math.ceil(sortedItems.length / capacity);
        const baseSize = Math.floor(sortedItems.length / numMoviles);
        const remainder = sortedItems.length % numMoviles;

        let offset = 0;
        for (let mIdx = 0; mIdx < numMoviles; mIdx++) {
          const size = baseSize + (mIdx < remainder ? 1 : 0);
          const slice = sortedItems.slice(offset, offset + size);
          offset += size;
          plannedGroups.push({
            labels: new Set([corridor.label]),
            items: slice
          });
        }
      }

      // Regla C: Consolidar grupos muy pequeños (1–2 pax) si caben en otro móvil del mismo bloque
      let merged = true;
      while (merged && plannedGroups.length > 1) {
        merged = false;
        // Buscar el grupo más pequeño con <= 2 pasajeros
        let smallIdx = -1;
        let smallSize = Infinity;
        for (let i = 0; i < plannedGroups.length; i++) {
          const len = plannedGroups[i].items.length;
          if (len <= 2 && len < smallSize) {
            smallSize = len;
            smallIdx = i;
          }
        }
        if (smallIdx === -1) break;

        // Buscar el móvil con menor carga donde quepa sin exceder capacity
        let targetIdx = -1;
        let targetSize = Infinity;
        for (let j = 0; j < plannedGroups.length; j++) {
          if (j === smallIdx) continue;
          const len = plannedGroups[j].items.length;
          if (len + smallSize <= capacity && len < targetSize) {
            targetSize = len;
            targetIdx = j;
          }
        }

        if (targetIdx !== -1) {
          const smallGroup = plannedGroups[smallIdx];
          const targetGroup = plannedGroups[targetIdx];
          smallGroup.labels.forEach(l => targetGroup.labels.add(l));
          targetGroup.items = sortGeoItems([...targetGroup.items, ...smallGroup.items]);
          plannedGroups.splice(smallIdx, 1);
          merged = true;
        }
      }
    }

    const moviles: BoardMovil[] = plannedGroups.map((group, idx) => {
      const movilNumber = idx + 1;
      const slice = group.items.map(x => x.shift);
      const labelList = [...group.labels].filter(l => l !== 'SIN SECTOR');
      const sectorTag =
        labelList.length === 0
          ? 'SIN SECTOR'
          : labelList.length === 1
            ? labelList[0]
            : 'MIXTO';

      const suggested =
        tipo === 'recogidas'
          ? suggestPickupTimesForMovil(horaBloque, slice.length)
          : { hora_llegada_estimada: null, horas_recogida: slice.map(() => null) };

      return {
        etiqueta_movil: `Móvil ${String(movilNumber).padStart(2, '0')} · ${sectorTag}`,
        orden_movil: movilNumber,
        hora_ingreso: tipo === 'recogidas' ? horaBloque : null,
        hora_llegada_estimada: tipo === 'recogidas' ? suggested.hora_llegada_estimada : null,
        hora_zarpe: tipo === 'zarpes' ? horaBloque : null,
        pasajeros: slice.map((s, pIdx) => ({
          pasajero_id: s.pasajero_id,
          turno_id: s.turno_id,
          orden: pIdx + 1,
          nombre: s.nombre,
          area: s.area ?? null,
          comuna: s.comuna ?? null,
          direccion: s.direccion ?? null,
          hora_recogida: tipo === 'recogidas' ? suggested.horas_recogida[pIdx] : null,
          hora_salida: formatTimeShort(s.hora_salida),
          salida_dia_siguiente: s.salida_dia_siguiente
        }))
      };
    });

    return {
      hora_bloque: horaBloque,
      moviles
    };
  });
}
