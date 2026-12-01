import { describe, it, expect } from 'vitest';
import {
  buildComputedScheduleBoard,
  buildSuggestedDailyBlocks,
  computeMajorityExitTime,
  suggestPickupTimesForMovil,
  type DailyScheduleBoardData,
  type DailyShiftInput
} from './scheduleBoardUtils';

describe('scheduleBoardUtils', () => {
  it('calcula correctamente la mayoría de hora de salida e ignora "Por confirmar"', () => {
    const mayoria = computeMajorityExitTime([
      { hora_salida: '14:00', salida_dia_siguiente: false },
      { hora_salida: '14:00', salida_dia_siguiente: false },
      { hora_salida: '14:00', salida_dia_siguiente: false },
      { hora_salida: null, salida_dia_siguiente: false },
      { hora_salida: '15:00', salida_dia_siguiente: false }
    ]);
    expect(mayoria).toBe('14:00');
  });

  it('genera tablero de Recogidas idéntico a la referencia (resaltados amarillos, Por confirmar y nota de día siguiente)', () => {
    const input: DailyScheduleBoardData = {
      cliente_id: 'cli-acciona',
      cliente_nombre: 'Acciona',
      emails_notificacion: ['ops@acciona.cl'],
      sede_nombre: 'Aeropuerto',
      fecha: '2026-11-29',
      tipo: 'recogidas',
      nota_programacion: 'Hora de salida según rol de turnos Noviembre',
      publicado_cliente: true,
      viajes: [
        {
          viaje_id: 'v1',
          etiqueta_movil: 'Móvil 01',
          orden_movil: 1,
          hora_ingreso: '05:00',
          hora_llegada_estimada: '04:55',
          pasajeros: [
            { pasajero_id: 'p1', orden: 1, nombre: 'Rodrigo Guzman', hora_recogida: '03:58', hora_salida: '14:00', salida_dia_siguiente: false },
            { pasajero_id: 'p2', orden: 2, nombre: 'Jairo Elgueta', hora_recogida: '04:29', hora_salida: null, salida_dia_siguiente: false },
            { pasajero_id: 'p3', orden: 3, nombre: 'Natalia Chavez', hora_recogida: '04:44', hora_salida: '14:00', salida_dia_siguiente: false }
          ]
        },
        {
          viaje_id: 'v2',
          etiqueta_movil: 'Móvil 02',
          orden_movil: 2,
          hora_ingreso: '05:00',
          hora_llegada_estimada: '05:05',
          pasajeros: [
            { pasajero_id: 'p4', orden: 1, nombre: 'Genesis Retamal', hora_recogida: '03:44', hora_salida: '14:00', salida_dia_siguiente: false },
            { pasajero_id: 'p5', orden: 2, nombre: 'Mariana Branada', hora_recogida: '04:20', hora_salida: '15:00', salida_dia_siguiente: false }
          ]
        },
        {
          viaje_id: 'v3',
          etiqueta_movil: 'Móvil 01',
          orden_movil: 1,
          hora_ingreso: '16:00',
          hora_llegada_estimada: '15:55',
          pasajeros: [
            { pasajero_id: 'p6', orden: 1, nombre: 'Kemel Taha', hora_recogida: '15:29', hora_salida: '01:00', salida_dia_siguiente: true },
            { pasajero_id: 'p7', orden: 2, nombre: 'Anais Acuña', hora_recogida: '15:41', hora_salida: null, salida_dia_siguiente: false }
          ]
        }
      ]
    };

    const board = buildComputedScheduleBoard(input);

    expect(board.titulo).toBe('INGRESOS AL AEROPUERTO – HORAS DE RECOGIDA');
    expect(board.subtitulo).toBe('Domingo 29/11/2026 · Hora de salida según rol de turnos Noviembre');
    expect(board.nota_dia_siguiente).toBe('* Corresponde al lunes 30/11.');
    expect(board.tiene_salidas_distintas).toBe(true);
    expect(board.bloques).toHaveLength(2);

    const b05 = board.bloques[0];
    expect(b05.hora_bloque).toBe('05:00');
    expect(b05.llegadas_resumen).toBe('04:55 / 05:05');
    expect(b05.mayoria_salida).toBe('14:00');
    // Jairo "Por confirmar" no se marca como distinta a mayoría
    expect(b05.moviles[0].pasajeros[1].salida_label).toBe('Por confirmar');
    expect(b05.moviles[0].pasajeros[1].salida_distinta_mayoria).toBe(false);
    // Mariana sale a las 15:00 (distinta a 14:00) => resaltada
    expect(b05.moviles[1].pasajeros[1].salida_distinta_mayoria).toBe(true);

    const b16 = board.bloques[1];
    expect(b16.hora_bloque).toBe('16:00');
    expect(b16.moviles[0].pasajeros[0].salida_label).toBe('01:00*');
    expect(b16.moviles[0].pasajeros[0].salida_distinta_mayoria).toBe(false);
  });

  it('ordena los Zarpes post-medianoche (01:00*) al final del día operativo', () => {
    const zarpesData: DailyScheduleBoardData = {
      cliente_id: 'cli-acciona',
      cliente_nombre: 'Acciona',
      emails_notificacion: [],
      sede_nombre: 'Aeropuerto',
      fecha: '2026-11-29',
      tipo: 'zarpes',
      publicado_cliente: true,
      viajes: [
        {
          viaje_id: 'z1',
          etiqueta_movil: 'Móvil 01',
          orden_movil: 1,
          hora_zarpe: '01:00',
          pasajeros: [
            { pasajero_id: 'p6', orden: 1, nombre: 'Kemel Taha', comuna: 'Talcahuano', hora_recogida: null, hora_salida: '01:00', salida_dia_siguiente: true }
          ]
        },
        {
          viaje_id: 'z2',
          etiqueta_movil: 'Móvil 01',
          orden_movil: 1,
          hora_zarpe: '14:00',
          pasajeros: [
            { pasajero_id: 'p1', orden: 1, nombre: 'Rodrigo Guzman', comuna: 'Concepción', hora_recogida: null, hora_salida: '14:00', salida_dia_siguiente: false }
          ]
        }
      ]
    };

    const board = buildComputedScheduleBoard(zarpesData);
    expect(board.titulo).toBe('SALIDAS DEL AEROPUERTO – ZARPES');
    expect(board.bloques.map(b => b.hora_bloque)).toEqual(['14:00', '01:00']);
    expect(board.bloques[1].salida_dia_siguiente_bloque).toBe(true);
    expect(board.nota_dia_siguiente).toBe('* Corresponde al lunes 30/11.');
  });

  it('sugiere bloques y horarios hacia atrás excluyendo fuera de radio / sin transporte', () => {
    const suggestedTimes = suggestPickupTimesForMovil('05:00', 3, {
      arrivalBufferMin: 5,
      lastStopBufferMin: 12,
      stepMinutes: 8
    });
    expect(suggestedTimes.hora_llegada_estimada).toBe('04:55');
    expect(suggestedTimes.horas_recogida).toEqual(['04:27', '04:35', '04:43']);

    const shifts: DailyShiftInput[] = [
      { turno_id: 't1', pasajero_id: 'p1', nombre: 'A', comuna: 'Concepción', hora_entrada: '05:00', hora_salida: '14:00', salida_dia_siguiente: false, requiere_transporte: true },
      { turno_id: 't2', pasajero_id: 'p2', nombre: 'B', comuna: 'Talcahuano', hora_entrada: '05:00', hora_salida: '14:00', salida_dia_siguiente: false, requiere_transporte: true },
      { turno_id: 't3', pasajero_id: 'p3', nombre: 'C', comuna: 'Coronel', hora_entrada: '05:00', hora_salida: '14:00', salida_dia_siguiente: false, requiere_transporte: false }
    ];

    const blocks = buildSuggestedDailyBlocks(shifts, 'recogidas', 1);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].moviles).toHaveLength(2); // Excluye a C (requiere_transporte: false) y divide por corredor geográfico
    expect(blocks[0].moviles[0].etiqueta_movil).toBe('Móvil 01 · SAN PEDRO - CCP');
    expect(blocks[0].moviles[1].etiqueta_movil).toBe('Móvil 02 · THNO - HLPN');
  });

  it('consolida en 1 móvil MIXTO si el total cabe en capacidad y separa equitativamente por corredor cuando supera capacidad', () => {
    const smallShifts: DailyShiftInput[] = [
      { turno_id: 't1', pasajero_id: 'p1', nombre: 'Ignacio Paredes', comuna: 'Concepción', hora_entrada: '04:00', hora_salida: '13:00', salida_dia_siguiente: false, usa_movilizacion: true },
      { turno_id: 't2', pasajero_id: 'p2', nombre: 'Genesis Retamal', comuna: 'San Pedro de la Paz', hora_entrada: '04:00', hora_salida: '13:00', salida_dia_siguiente: false, usa_movilizacion: true },
      { turno_id: 't3', pasajero_id: 'p3', nombre: 'Leticia Gomez', comuna: 'Hualpén', hora_entrada: '04:00', hora_salida: '14:00', salida_dia_siguiente: false, usa_movilizacion: true },
      { turno_id: 't4', pasajero_id: 'p4', nombre: 'Sebastian Sanhueza', comuna: 'Talcahuano', hora_entrada: '04:00', hora_salida: '13:00', salida_dia_siguiente: false, usa_movilizacion: true },
      { turno_id: 't5', pasajero_id: 'p5', nombre: 'Karla Moncada', comuna: 'Concepción', hora_entrada: '04:00', hora_salida: '13:00', salida_dia_siguiente: false, usa_movilizacion: false },
      { turno_id: 't6', pasajero_id: 'p6', nombre: 'Pedro Chiguayante', comuna: 'Chiguayante', hora_entrada: '04:00', hora_salida: '13:00', salida_dia_siguiente: false, usa_movilizacion: true }
    ];

    // Con cap 7: 4 pax activos caben en 1 solo móvil MIXTO (Karla y Chiguayante excluidos)
    const consolidated = buildSuggestedDailyBlocks(smallShifts, 'recogidas', 7);
    expect(consolidated).toHaveLength(1);
    expect(consolidated[0].moviles).toHaveLength(1);
    expect(consolidated[0].moviles[0].etiqueta_movil).toBe('Móvil 01 · MIXTO');
    expect(consolidated[0].moviles[0].pasajeros).toHaveLength(4);

    // Con cap 3: supera capacidad -> separa por corredor SAN PEDRO - CCP (2) y THNO - HLPN (2)
    const split = buildSuggestedDailyBlocks(smallShifts, 'recogidas', 3);
    expect(split[0].moviles).toHaveLength(2);
    expect(split[0].moviles[0].etiqueta_movil).toBe('Móvil 01 · SAN PEDRO - CCP');
    expect(split[0].moviles[0].pasajeros.map(p => p.nombre)).toEqual(['Genesis Retamal', 'Ignacio Paredes']);
    expect(split[0].moviles[1].etiqueta_movil).toBe('Móvil 02 · THNO - HLPN');
    expect(split[0].moviles[1].pasajeros.map(p => p.nombre)).toEqual(['Sebastian Sanhueza', 'Leticia Gomez']);

    // Distribución equitativa: 8 pasajeros de Concepción con cap 7 => 4 y 4 (no 7 y 1)
    const eightCcp: DailyShiftInput[] = Array.from({ length: 8 }, (_, i) => ({
      turno_id: `e${i}`,
      pasajero_id: `pe${i}`,
      nombre: `Pasajero ${i + 1}`,
      comuna: 'Concepción',
      hora_entrada: '05:30',
      hora_salida: '14:30',
      salida_dia_siguiente: false
    }));
    const balanced = buildSuggestedDailyBlocks(eightCcp, 'recogidas', 7);
    expect(balanced[0].moviles).toHaveLength(2);
    expect(balanced[0].moviles[0].pasajeros).toHaveLength(4);
    expect(balanced[0].moviles[1].pasajeros).toHaveLength(4);
  });
});
