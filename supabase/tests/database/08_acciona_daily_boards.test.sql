BEGIN;
SELECT plan(9);

SET search_path TO public, public;

-- Setup datos aislados
INSERT INTO clientes_corporativos (id, nombre_corporativo, rut_identificador, estado, permite_carga_rol_b2b, emails_notificacion) VALUES
('c8111111-1111-1111-1111-111111111111', 'Acciona Test', '76111222-3', 'activo', false, ARRAY['ops@acciona.cl']),
('c8222222-2222-2222-2222-222222222222', 'Otro Cliente Test', '76999888-7', 'activo', false, ARRAY['ops@otro.cl'])
ON CONFLICT DO NOTHING;

INSERT INTO auth.users (id, email) VALUES
('u8111111-1111-1111-1111-111111111111', 'admin_s1@neira.cl'),
('u8222222-2222-2222-2222-222222222222', 'b2b_acciona@acciona.cl'),
('u8333333-3333-3333-3333-333333333333', 'b2b_otro@otro.cl')
ON CONFLICT DO NOTHING;

INSERT INTO perfiles (id, auth_user_id, email, nombre_completo, rol, estado) VALUES
('p8111111-1111-1111-1111-111111111111', 'u8111111-1111-1111-1111-111111111111', 'admin_s1@neira.cl', 'Admin Neira', 'ADMIN', 'activo'),
('p8222222-2222-2222-2222-222222222222', 'u8222222-2222-2222-2222-222222222222', 'b2b_acciona@acciona.cl', 'Coord Acciona', 'CLIENTE_B2B', 'activo'),
('p8333333-3333-3333-3333-333333333333', 'u8333333-3333-3333-3333-333333333333', 'b2b_otro@otro.cl', 'Coord Otro', 'CLIENTE_B2B', 'activo')
ON CONFLICT DO NOTHING;

INSERT INTO usuarios_cliente_b2b (perfil_id, cliente_corporativo_id) VALUES
('p8222222-2222-2222-2222-222222222222', 'c8111111-1111-1111-1111-111111111111'),
('p8333333-3333-3333-3333-333333333333', 'c8222222-2222-2222-2222-222222222222')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION test_set_role_s1(p_uid UUID) RETURNS void AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', format('{"sub": "%s", "role": "authenticated"}', p_uid), true);
  SET LOCAL ROLE authenticated;
END;
$$ LANGUAGE plpgsql;

-- TEST 1: CLIENTE_B2B no puede importar rol mientras permite_carga_rol_b2b = false
SELECT test_set_role_s1('u8222222-2222-2222-2222-222222222222');
SELECT throws_ok(
  $$ SELECT import_acciona_roster('c8111111-1111-1111-1111-111111111111', '[]'::JSONB) $$,
  'La carga directa de rol no está habilitada para su cuenta. Contacte a Neira Transportes.',
  'B2B debe quedar bloqueado si permite_carga_rol_b2b es false'
);

-- TEST 2: ADMIN importa rol de Acciona incluyendo pasajero sin RUT y turno nocturno
SELECT test_set_role_s1('u8111111-1111-1111-1111-111111111111');
SELECT is(
  (import_acciona_roster(
    'c8111111-1111-1111-1111-111111111111',
    '[
      {
        "rut": "20439729-5",
        "nombre_completo": "Mariana Paola Branada Muñoz",
        "area": "SPAX",
        "comuna": "Concepción",
        "direccion": "Av Prueba 123",
        "turnos": [
          {"fecha": "2026-11-29", "estado_dia": "turno", "hora_entrada": "05:00", "hora_salida": "15:00", "salida_dia_siguiente": false, "codigo_raw": "0500-1500 (9)"}
        ]
      },
      {
        "rut": "",
        "nombre_completo": "Kemel Taha",
        "area": "TOA",
        "comuna": "Talcahuano",
        "direccion": "Calle Secreta 456",
        "turnos": [
          {"fecha": "2026-11-29", "estado_dia": "turno", "hora_entrada": "16:00", "hora_salida": "01:00", "salida_dia_siguiente": true, "codigo_raw": "1600-0100 (8)"}
        ]
      }
    ]'::JSONB
  )->>'turnos_creados')::INT,
  2,
  'ADMIN debe importar 2 turnos correctamente incluyendo pasajero sin RUT'
);

-- TEST 3: Re-importacion idempotente (sin duplicar) + cancelacion al pasar a libre
SELECT is(
  (import_acciona_roster(
    'c8111111-1111-1111-1111-111111111111',
    '[
      {
        "rut": "20439729-5",
        "nombre_completo": "Mariana Paola Branada Muñoz",
        "area": "SPAX",
        "turnos": [
          {"fecha": "2026-11-29", "estado_dia": "turno", "hora_entrada": "05:00", "hora_salida": "15:00", "salida_dia_siguiente": false, "codigo_raw": "0500-1500 (9)"}
        ]
      },
      {
        "rut": "",
        "nombre_completo": "Kemel Taha",
        "area": "TOA",
        "turnos": [
          {"fecha": "2026-11-29", "estado_dia": "libre", "codigo_raw": "LI"}
        ]
      }
    ]'::JSONB
  )->>'turnos_cancelados')::INT,
  1,
  'Re-importar como LI debe cancelar el turno previo idempotentemente'
);

-- TEST 4: Guardar tablero en borrador (publicado = false)
SELECT lives_ok(
  $$
  SELECT save_daily_dispatch_plan(
    'c8111111-1111-1111-1111-111111111111',
    '2026-11-29',
    'recogidas',
    jsonb_build_array(
      jsonb_build_object(
        'hora_bloque', '05:00',
        'moviles', jsonb_build_array(
          jsonb_build_object(
            'etiqueta_movil', 'Móvil 01',
            'hora_llegada_estimada', '04:55',
            'pasajeros', jsonb_build_array(
              jsonb_build_object(
                'pasajero_id', (SELECT id FROM pasajeros WHERE cliente_corporativo_id = 'c8111111-1111-1111-1111-111111111111' AND nombre_completo = 'Mariana Paola Branada Muñoz' LIMIT 1),
                'orden', 1,
                'hora_recogida', '04:20',
                'hora_salida', '15:00',
                'salida_dia_siguiente', false
              )
            )
          )
        )
      )
    ),
    'Hora de salida según rol de turnos Noviembre',
    false
  )
  $$,
  'ADMIN debe poder guardar tablero diario en borrador'
);

-- TEST 5: B2B no ve tableros no publicados
SELECT test_set_role_s1('u8222222-2222-2222-2222-222222222222');
SELECT is(
  jsonb_array_length(get_daily_schedule_board('c8111111-1111-1111-1111-111111111111', '2026-11-29', 'recogidas')->'viajes'),
  0,
  'CLIENTE_B2B no debe ver tableros en borrador'
);

-- TEST 6: ADMIN publica el tablero y B2B lo ve SIN direccion domiciliaria expuesta
SELECT test_set_role_s1('u8111111-1111-1111-1111-111111111111');
SELECT lives_ok(
  $$
  UPDATE viajes SET publicado_cliente = true
  WHERE cliente_corporativo_id = 'c8111111-1111-1111-1111-111111111111' AND fecha_servicio = '2026-11-29'
  $$,
  'ADMIN publica el tablero'
);

SELECT test_set_role_s1('u8222222-2222-2222-2222-222222222222');
SELECT is(
  jsonb_array_length(get_daily_schedule_board('c8111111-1111-1111-1111-111111111111', '2026-11-29', 'recogidas')->'viajes'),
  1,
  'CLIENTE_B2B debe ver su tablero publicado'
);

SELECT is(
  get_daily_schedule_board('c8111111-1111-1111-1111-111111111111', '2026-11-29', 'recogidas')->'viajes'->0->'pasajeros'->0->>'direccion',
  NULL,
  'CLIENTE_B2B no debe recibir direccion domiciliaria exacta en el tablero'
);

-- TEST 9: Aislamiento entre clientes (Otro B2B intentando consultar cliente Acciona)
SELECT test_set_role_s1('u8333333-3333-3333-3333-333333333333');
SELECT is(
  get_daily_schedule_board('c8111111-1111-1111-1111-111111111111', '2026-11-29', 'recogidas')->>'cliente_id',
  'c8222222-2222-2222-2222-222222222222',
  'B2B de otra empresa siempre queda forzado a su propio cliente_corporativo_id'
);

ROLLBACK;
