/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import {
  parseShiftCell,
  parseAccionaRosterWorkbook,
  parseAccionaRosterArrayBuffer,
  toTitleCaseName,
  normalizeRut
} from './accionaRosterParser';

describe('accionaRosterParser', () => {
  it('parseShiftCell reconoce turnos normales, sin espacio, cruce de medianoche y códigos libres', () => {
    expect(parseShiftCell('0400-1400 (9)')).toMatchObject({
      estado_dia: 'turno',
      hora_entrada: '04:00',
      hora_salida: '14:00',
      salida_dia_siguiente: false
    });

    expect(parseShiftCell('1400-0000(9)')).toMatchObject({
      estado_dia: 'turno',
      hora_entrada: '14:00',
      hora_salida: '00:00',
      salida_dia_siguiente: true
    });

    expect(parseShiftCell('1600-0100 (8)')).toMatchObject({
      estado_dia: 'turno',
      hora_entrada: '16:00',
      hora_salida: '01:00',
      salida_dia_siguiente: true
    });

    for (const code of ['LI', 'DOM', 'LM', 'VA', 'CUR', 'CURSO', 'LS', '']) {
      const res = parseShiftCell(code);
      expect(res.estado_dia).toBe('libre');
      expect(res.recognized).toBe(true);
    }
  });

  it('normaliza nombres en Title Case y RUTs chilenos', () => {
    expect(toTitleCaseName('MARIANA PAOLA')).toBe('Mariana Paola');
    expect(toTitleCaseName('SAN MARTIN DE LA VEGA')).toBe('San Martin de la Vega');
    expect(normalizeRut('17.955.990-k')).toBe('17955990-K');
    expect(normalizeRut('10938548')).toBe('10938548');
  });

  it('parsea una matriz sintética estilo Acciona con áreas, RUT faltante y FUERA RADIO', () => {
    const aoa: unknown[][] = [
      [],
      [
        '', '', 'JORRNADA', 'OBS', 'STATUS', 'PUENTE', 'VENTA', 'SUP', '1234', '', 'SPAX',
        new Date(Date.UTC(2026, 9, 1)),
        new Date(Date.UTC(2026, 9, 2)),
        new Date(Date.UTC(2026, 9, 3)),
        new Date(Date.UTC(2026, 9, 4)),
        new Date(Date.UTC(2026, 9, 5)),
        new Date(Date.UTC(2026, 9, 6)),
        new Date(Date.UTC(2026, 9, 7)),
        '' // Columna subtotal semanal
      ],
      [
        '', '', 44, 'SUPERVISOR SERVICIO AL PASAJERO', '', 'SI', 'SI', 'X', '20439729-5', 'BRANADA MUÑOZ', 'MARIANA PAOLA',
        '0400-1400 (9)', 'LI', '1600-0100 (8)', 'DOM', '0500-1500 (9)', 'LI', '0400-1300 (8)', 34
      ],
      [
        '', 'FUERA RADIO', 44, 'TOA', '', '', '', '', '', 'TAHA', 'KEMEL',
        'LI', 'LI', '1600-0100 (8)', '1600-0100 (8)', 'LI', '1500-0000 (8)', 'LI', 24
      ]
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');

    const result = parseAccionaRosterWorkbook(wb);

    expect(result.fechas).toHaveLength(7);
    expect(result.fechaInicio).toBe('2026-10-01');
    expect(result.fechaFin).toBe('2026-10-07');
    expect(result.trabajadores).toHaveLength(2);

    const mariana = result.trabajadores[0];
    expect(mariana.nombre_completo).toBe('Mariana Paola Branada Muñoz');
    expect(mariana.rut_normalizado).toBe('20439729-5');
    expect(mariana.area).toBe('SPAX');
    expect(mariana.fuera_radio).toBe(false);
    expect(mariana.turnos[2]).toMatchObject({
      fecha: '2026-10-03',
      estado_dia: 'turno',
      hora_entrada: '16:00',
      hora_salida: '01:00',
      salida_dia_siguiente: true
    });

    const kemel = result.trabajadores[1];
    expect(kemel.nombre_completo).toBe('Kemel Taha');
    expect(kemel.rut_normalizado).toBe('');
    expect(kemel.fuera_radio).toBe(true);
    expect(result.advertencias.length).toBeGreaterThanOrEqual(2);
  });

  it('parsea el archivo real de Acciona en tmp/ si está presente en el entorno', () => {
    const excelPath = fileURLToPath(
      new URL('../../../tmp/SUPERVISORES ROL OCTUBRE CCP 2026 V6 (13OCT).xlsx', import.meta.url)
    );
    if (!fs.existsSync(excelPath)) {
      return;
    }

    const buffer = fs.readFileSync(excelPath);
    const result = parseAccionaRosterArrayBuffer(new Uint8Array(buffer));

    expect(result.sheetName).toBe('Hoja1');
    expect(result.fechas).toHaveLength(42);
    expect(result.fechaInicio).toBe('2026-09-21');
    expect(result.fechaFin).toBe('2026-11-01');
    expect(result.areas).toEqual(expect.arrayContaining(['SPAX', 'OPS', 'TOA A4', 'TOA B', 'TOA']));
    expect(result.trabajadores.length).toBeGreaterThanOrEqual(90);

    // Verificar colaboradores con RUT completo, RUT sin DV y sin RUT
    const mariana = result.trabajadores.find(t => t.nombre_completo.includes('Mariana Paola Branada'));
    expect(mariana).toBeDefined();
    expect(mariana?.rut_normalizado).toBe('20439729-5');

    const andres = result.trabajadores.find(t => t.nombre_completo === 'Andres Andrades');
    expect(andres).toBeDefined();
    expect(andres?.rut_normalizado).toBe('10938548');

    const kemel = result.trabajadores.find(t => t.nombre_completo === 'Kemel Taha');
    expect(kemel).toBeDefined();
    expect(kemel?.rut_normalizado).toBe('');

    const juanDavid = result.trabajadores.find(t => t.nombre_completo.includes('Juan David Morales'));
    expect(juanDavid).toBeDefined();
  });

  it('corrige cruce de año (2026-12-31 -> 2026-01-01 => 2027-01-01) y descarta fechas sueltas fuera de orden al final', () => {
    const aoa: unknown[][] = [
      [],
      [
        '', '', 'JORRNADA', 'OBS', '', '', '', '', '1234', '', 'SPAX',
        '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
        '2026-01-01', '2026-01-02', '2026-11-01'
      ],
      [
        '', '', 42, 'SUPERVISOR', '', 'SI', 'SI', 'X', '13309067-3', 'ARRIAGADA VALENZUELA', 'LORETO',
        '0400-1300 (8)', 'LI', '0400-1400 (9)', '0600-1500 (8)', '0530-1430 (8)',
        'VA', 'VA', ''
      ]
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');

    const res = parseAccionaRosterWorkbook(wb);
    expect(res.fechaInicio).toBe('2026-12-27');
    expect(res.fechaFin).toBe('2027-01-02');
    expect(res.fechas).not.toContain('2026-11-01');
    expect(res.totalTurnosActivos).toBe(4);
  });
});
