import * as XLSX from 'xlsx';

export interface AccionaDailyShift {
  fecha: string; // YYYY-MM-DD
  estado_dia: 'turno' | 'libre';
  hora_entrada: string | null; // HH:MM
  hora_salida: string | null; // HH:MM
  salida_dia_siguiente: boolean;
  codigo_raw: string;
}

export interface AccionaWorkerRoster {
  rut: string; // Puede venir vacío si el Excel no trae RUT
  rut_normalizado: string;
  apellidos: string;
  nombres: string;
  nombre_completo: string; // "Nombres Apellidos" en Title Case
  area: string; // SPAX, OPS, TOA A4, TOA B, TOA...
  cargo: string; // Col D (OBS)
  fuera_radio: boolean;
  notas_col_h: string;
  fila_excel: number;
  turnos: AccionaDailyShift[];
}

export interface AccionaRosterParseResult {
  sheetName: string;
  fechaInicio: string | null;
  fechaFin: string | null;
  fechas: string[];
  areas: string[];
  trabajadores: AccionaWorkerRoster[];
  totalTurnosActivos: number;
  totalDiasLibres: number;
  advertencias: string[];
}

const NON_WORKING_CODES = new Set(['LI', 'DOM', 'LM', 'VA', 'CUR', 'CURSO', 'LS', 'SL', 'LIBRE', 'VAC', 'LIC']);

const LOWERCASE_PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'san']);

export function toTitleCaseName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .split(' ')
    .map((word, index) => {
      if (index > 0 && LOWERCASE_PARTICLES.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function normalizeRut(raw: unknown): string {
  const str = String(raw ?? '').trim().toUpperCase();
  if (!str) return '';
  return str.replace(/[^0-9K-]/g, '');
}

export function parseShiftCell(raw: unknown): {
  estado_dia: 'turno' | 'libre';
  hora_entrada: string | null;
  hora_salida: string | null;
  salida_dia_siguiente: boolean;
  codigo_raw: string;
  recognized: boolean;
} {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) {
    return {
      estado_dia: 'libre',
      hora_entrada: null,
      hora_salida: null,
      salida_dia_siguiente: false,
      codigo_raw: '',
      recognized: true
    };
  }

  // Formato Acciona: "0400-1400 (9)", "1400-0000(9)", "1600-0100 (8)", o "04:00-14:00"
  const match = text.match(/^(\d{2}):?(\d{2})\s*-\s*(\d{2}):?(\d{2})/);
  if (match) {
    const eh = Number(match[1]);
    const em = Number(match[2]);
    const sh = Number(match[3]);
    const sm = Number(match[4]);

    if (eh <= 23 && em <= 59 && sh <= 24 && sm <= 59) {
      const normalizedSh = sh === 24 ? 0 : sh;
      const entradaMin = eh * 60 + em;
      const salidaMin = normalizedSh * 60 + sm;
      const hora_entrada = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
      const hora_salida = `${String(normalizedSh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;

      return {
        estado_dia: 'turno',
        hora_entrada,
        hora_salida,
        salida_dia_siguiente: salidaMin <= entradaMin,
        codigo_raw: text,
        recognized: true
      };
    }
  }

  const upper = text.toUpperCase();
  if (NON_WORKING_CODES.has(upper)) {
    return {
      estado_dia: 'libre',
      hora_entrada: null,
      hora_salida: null,
      salida_dia_siguiente: false,
      codigo_raw: upper,
      recognized: true
    };
  }

  return {
    estado_dia: 'libre',
    hora_entrada: null,
    hora_salida: null,
    salida_dia_siguiente: false,
    codigo_raw: text,
    recognized: false
  };
}

function toIsoDate(val: unknown): string | null {
  if (val instanceof Date && !isNaN(val.getTime())) {
    // Compensar desfases de zona horaria/LMT introducidos por SheetJS alrededor de medianoche
    const adjusted = new Date(val.getTime() + 6 * 3600 * 1000);
    const year = adjusted.getUTCFullYear();
    if (year < 2000 || year > 2100) return null;
    const month = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
    const day = String(adjusted.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (typeof val === 'number' && val > 40000 && val < 70000) {
    const serialDay = Math.round(val);
    const d = new Date((serialDay - 25569) * 86400 * 1000);
    if (!isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return trimmed;
    const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
  }
  return null;
}

function extractDateColumnsFromRow(row: unknown[]): Array<{ col: number; fecha: string }> {
  const rawCols: Array<{ col: number; fecha: string }> = [];
  for (let c = 0; c < row.length; c++) {
    const iso = toIsoDate(row[c]);
    if (iso) {
      rawCols.push({ col: c, fecha: iso });
    }
  }
  if (rawCols.length === 0) return [];

  // Normalizar cruce de año (ej. 2026-12-31 seguido de 2026-01-01 => 2027-01-01)
  // y descartar fechas sueltas fuera de secuencia al final de la hoja (ej. 2026-11-01)
  const cleaned: Array<{ col: number; fecha: string }> = [];
  const seenDates = new Set<string>();
  let prevDate = rawCols[0].fecha;
  cleaned.push(rawCols[0]);
  seenDates.add(prevDate);

  for (let i = 1; i < rawCols.length; i++) {
    let cur = rawCols[i].fecha;
    const [py, pm] = prevDate.split('-').map(Number);
    const [cy, cm, cd] = cur.split('-').map(Number);

    // Si veníamos de diciembre y la celda siguiente dice enero del mismo año,
    // o si ya cruzamos a enero del año siguiente pero el Excel mantiene el año anterior (ej. 2026-01-02 tras 2027-01-01)
    if ((pm === 12 && cm === 1 && cy === py) || (pm === 1 && cm === 1 && cy === py - 1)) {
      cur = `${cy + 1}-01-${String(cd).padStart(2, '0')}`;
    }

    // Descartar fechas sueltas que retroceden en el tiempo (ej. celda auxiliar 2026-11-01 al final)
    if (cur <= prevDate) {
      continue;
    }

    if (!seenDates.has(cur)) {
      cleaned.push({ col: rawCols[i].col, fecha: cur });
      seenDates.add(cur);
      prevDate = cur;
    }
  }

  return cleaned;
}

function isSummaryOrNoiseRow(apellidos: string, nombres: string): boolean {
  const combined = `${apellidos} ${nombres}`.trim().toUpperCase();
  if (!combined) return true;
  if (/^R\d{2,4}$/.test(combined)) return true;
  if (combined.includes('TURNO FALTANTE')) return true;
  if (combined.includes('SERVICIO AL PASAJERO')) return true;
  if (combined.includes('OPERACIONES')) return true;
  if (combined.includes('HORAS DE RECOGIDA')) return true;
  if (combined.includes('ZARPE')) return true;
  if (/^(AM|PM|NN_|INTER)\b/.test(combined)) return true;
  return false;
}

/**
 * Parsea un libro Excel de planificación mensual de turnos de Acciona
 * (ej. "SUPERVISORES ROL OCTUBRE CCP 2026 V6 (13OCT).xlsx") sin requerir reformateo manual.
 */
export function parseAccionaRosterWorkbook(workbook: XLSX.WorkBook): AccionaRosterParseResult {
  const advertencias: string[] = [];

  // 1. Buscar la hoja que contenga la grilla horizontal de fechas (minimo 7 fechas en una fila)
  let targetSheetName = workbook.SheetNames[0] || '';
  let rows: unknown[][] = [];
  let dateColumns: Array<{ col: number; fecha: string }> = [];

  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name];
    const sheetRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: ''
    });

    for (let r = 0; r < Math.min(sheetRows.length, 30); r++) {
      const foundDates = extractDateColumnsFromRow(sheetRows[r] || []);
      if (foundDates.length >= 7) {
        targetSheetName = name;
        rows = sheetRows;
        dateColumns = foundDates;
        break;
      }
    }
    if (dateColumns.length >= 7) break;
  }

  if (dateColumns.length < 7) {
    throw new Error(
      'No se detectó la matriz de fechas del rol de Acciona (se esperaban al menos 7 columnas de fecha en la fila de cabecera).'
    );
  }

  // Determinar indices de columnas de identificacion respecto a la primera columna de fecha
  // En el formato Acciona: Col I (8) = RUT, Col J (9) = Apellidos, Col K (10) = Nombres, Col L (11) = Primera fecha
  const firstDateCol = dateColumns[0].col;
  const colNombres = firstDateCol - 1;
  const colApellidos = firstDateCol - 2;
  const colRut = firstDateCol - 3;

  const trabajadores: AccionaWorkerRoster[] = [];
  const areasSet = new Set<string>();
  const unknownCodes = new Set<string>();
  let currentArea = 'GENERAL';
  let totalTurnosActivos = 0;
  let totalDiasLibres = 0;
  let sinRutCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];

    // Detectar fila cabecera de sección (ej. SPAX, OPS, TOA A4, TOA B, TOA)
    const rowDates = extractDateColumnsFromRow(r);
    if (rowDates.length >= 7) {
      dateColumns = rowDates;
      const areaLabel = String(r[colNombres] || r[colApellidos] || '').trim();
      if (areaLabel) {
        currentArea = areaLabel.toUpperCase();
      }
      continue;
    }

    const rawRut = String(r[colRut] ?? '').trim();
    const rawApellidos = String(r[colApellidos] ?? '').trim();
    const rawNombres = String(r[colNombres] ?? '').trim();
    const rutNorm = normalizeRut(rawRut);
    const hasStandardRut = /^\d{6,9}(-[0-9K])?$/.test(rutNorm);

    // Verificar si la fila contiene celdas de turno o codigos de licencia/libre en las columnas de fecha
    let recognizedDateCells = 0;
    let workingShiftCells = 0;
    const turnos: AccionaDailyShift[] = [];

    for (const dc of dateColumns) {
      const parsed = parseShiftCell(r[dc.col]);
      if (parsed.codigo_raw !== '' && parsed.recognized) {
        recognizedDateCells++;
      } else if (parsed.codigo_raw !== '' && !parsed.recognized) {
        // Ignorar numeros puros (filas de totales de dotacion)
        if (!/^-?\d+(\.\d+)?$/.test(parsed.codigo_raw)) {
          unknownCodes.add(parsed.codigo_raw);
        }
      }

      if (parsed.estado_dia === 'turno') {
        workingShiftCells++;
      }

      turnos.push({
        fecha: dc.fecha,
        estado_dia: parsed.estado_dia,
        hora_entrada: parsed.hora_entrada,
        hora_salida: parsed.hora_salida,
        salida_dia_siguiente: parsed.salida_dia_siguiente,
        codigo_raw: parsed.codigo_raw
      });
    }

    // Es fila de colaborador si tiene RUT chileno (con o sin DV) O si tiene nombre valido + varias celdas reconocidas de rol
    const hasName = rawApellidos.length >= 2 || rawNombres.length >= 2;
    const isWorkerRow =
      (hasStandardRut && hasName) ||
      (!hasStandardRut && hasName && !isSummaryOrNoiseRow(rawApellidos, rawNombres) && recognizedDateCells >= 5);

    if (!isWorkerRow) continue;

    // Ignorar filas donde el campo nombre es un numero o fecha (filas resumen)
    if (r[colNombres] instanceof Date || /^\d+$/.test(rawNombres)) continue;

    const cargo = String(r[3] ?? '').trim();
    const colB = String(r[1] ?? '').trim().toUpperCase();
    const fueraRadio = colB.includes('FUERA RADIO');
    const notasColH = String(r[7] ?? '').trim();

    const nombresTitle = toTitleCaseName(rawNombres);
    const apellidosTitle = toTitleCaseName(rawApellidos);
    const nombreCompleto = `${nombresTitle} ${apellidosTitle}`.trim();

    if (!nombreCompleto) continue;

    if (!hasStandardRut) {
      sinRutCount++;
    }

    const effectiveArea = currentArea || cargo.toUpperCase() || 'GENERAL';
    areasSet.add(effectiveArea);

    totalTurnosActivos += workingShiftCells;
    totalDiasLibres += turnos.length - workingShiftCells;

    trabajadores.push({
      rut: rawRut,
      rut_normalizado: hasStandardRut ? rutNorm : '',
      apellidos: apellidosTitle,
      nombres: nombresTitle,
      nombre_completo: nombreCompleto,
      area: effectiveArea,
      cargo,
      fuera_radio: fueraRadio,
      notas_col_h: notasColH,
      fila_excel: i + 1,
      turnos
    });
  }

  if (sinRutCount > 0) {
    advertencias.push(
      `${sinRutCount} colaborador(es) no tienen RUT completo en la planilla y se identificarán por nombre.`
    );
  }

  const fueraRadioCount = trabajadores.filter(t => t.fuera_radio).length;
  if (fueraRadioCount > 0) {
    advertencias.push(
      `${fueraRadioCount} colaborador(es) figuran como "FUERA RADIO" y quedarán excluidos por defecto de la asignación de móviles.`
    );
  }

  if (unknownCodes.size > 0) {
    advertencias.push(
      `Se detectaron códigos no estándar tratados como libre: ${[...unknownCodes].slice(0, 6).join(', ')}.`
    );
  }

  const fechas = [...new Set(dateColumns.map(d => d.fecha))].sort((a, b) => a.localeCompare(b));

  return {
    sheetName: targetSheetName,
    fechaInicio: fechas[0] ?? null,
    fechaFin: fechas[fechas.length - 1] ?? null,
    fechas,
    areas: [...areasSet],
    trabajadores,
    totalTurnosActivos,
    totalDiasLibres,
    advertencias
  };
}

export function parseAccionaRosterArrayBuffer(buffer: ArrayBuffer | Uint8Array): AccionaRosterParseResult {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  return parseAccionaRosterWorkbook(workbook);
}
