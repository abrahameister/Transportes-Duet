import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface BoardPassengerRow {
  orden: number
  nombre: string
  comuna?: string | null
  hora_recogida: string | null
  hora_salida: string | null
  salida_dia_siguiente: boolean
}

interface BoardMovil {
  etiqueta_movil: string
  orden_movil: number
  hora_ingreso?: string | null
  hora_llegada_estimada?: string | null
  hora_zarpe?: string | null
  conductor_nombre?: string | null
  vehiculo_patente?: string | null
  pasajeros: BoardPassengerRow[]
}

interface DailyBoardPayload {
  cliente_id: string
  cliente_nombre: string
  contacto_email?: string | null
  emails_notificacion: string[]
  sede_nombre: string
  fecha: string
  tipo: 'recogidas' | 'zarpes'
  nota_programacion?: string | null
  viajes: BoardMovil[]
}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatTimeShort(hhmm?: string | null): string | null {
  if (!hhmm) return null
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function formatSpanishDateHeader(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  const dow = DIAS_SEMANA[date.getUTCDay()]
  return `${dow} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
}

function formatNextDayFootnote(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return '* Corresponde al día siguiente.'
  const next = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0))
  const dow = DIAS_SEMANA[next.getUTCDay()].toLowerCase()
  const dd = String(next.getUTCDate()).padStart(2, '0')
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0')
  return `* Corresponde al ${dow} ${dd}/${mm}.`
}

function getSpanishMonthName(isoDate: string): string {
  const m = Number(isoDate.split('-')[1])
  return m >= 1 && m <= 12 ? MESES[m - 1] : ''
}

function computeMajorityExit(passengers: BoardPassengerRow[]): string | null {
  const counts = new Map<string, number>()
  let total = 0
  for (const p of passengers) {
    const t = formatTimeShort(p.hora_salida)
    if (!t) continue
    const key = p.salida_dia_siguiente ? `${t}*` : t
    counts.set(key, (counts.get(key) || 0) + 1)
    total++
  }
  if (total === 0) return null
  if (counts.size === 1) return [...counts.keys()][0]

  let topKey: string | null = null
  let topCount = 0
  let tied = false
  for (const [k, c] of counts.entries()) {
    if (c > topCount) {
      topKey = k
      topCount = c
      tied = false
    } else if (c === topCount) {
      tied = true
    }
  }
  return tied ? null : topKey
}

function renderScheduleEmailHtml(board: DailyBoardPayload, extraNote?: string): { html: string; defaultSubject: string } {
  const isRecogidas = board.tipo === 'recogidas'
  const sedeNombre = board.sede_nombre || 'Aeropuerto de Concepción'
  const sedeUpper = sedeNombre.toUpperCase()
  const fechaFormateada = formatSpanishDateHeader(board.fecha)
  const mesNombre = getSpanishMonthName(board.fecha)

  const titulo = isRecogidas
    ? `INGRESOS AL ${sedeUpper} – HORAS DE RECOGIDA`
    : `SALIDAS DEL ${sedeUpper} – ZARPES`

  const notaSubtitulo = board.nota_programacion?.trim() ||
    (isRecogidas
      ? `Hora de salida según rol de turnos ${mesNombre}`.trim()
      : `Horarios de zarpe según rol de turnos ${mesNombre}`.trim())

  const subtitulo = `${fechaFormateada} · ${notaSubtitulo}`

  const defaultSubject = isRecogidas
    ? `Recogidas ${sedeNombre} — ${fechaFormateada} (${board.cliente_nombre})`
    : `Zarpes ${sedeNombre} — ${fechaFormateada} (${board.cliente_nombre})`

  // Agrupar viajes por bloque horario
  const blocksMap = new Map<string, BoardMovil[]>()
  for (const movil of board.viajes || []) {
    const rawTime = isRecogidas
      ? formatTimeShort(movil.hora_ingreso) || '00:00'
      : formatTimeShort(movil.hora_zarpe) || '00:00'
    const isNextDay = !isRecogidas && (
      movil.pasajeros.some((p) => p.salida_dia_siguiente) || timeToMinutes(rawTime) < 360
    )
    const key = `${isNextDay ? '2' : '1'}_${rawTime}`
    const arr = blocksMap.get(key) || []
    arr.push(movil)
    blocksMap.set(key, arr)
  }

  const sortedKeys = [...blocksMap.keys()].sort((a, b) => a.localeCompare(b))
  let hasNextDayExit = false
  let hasDifferentExit = false
  const totalMoviles = (board.viajes || []).length
  const totalPasajeros = (board.viajes || []).reduce((acc, m) => acc + (m.pasajeros?.length || 0), 0)
  const logoUrl = 'https://app.neiratransportes.cl/Neira_Logo.png'

  const blockCardsHtml = sortedKeys.map((key) => {
    const [prefix, horaBloque] = key.split('_')
    const isNextDayBlock = prefix === '2'
    const moviles = (blocksMap.get(key) || []).sort((a, b) => (a.orden_movil || 1) - (b.orden_movil || 1))
    const allPax = moviles.flatMap((m) => m.pasajeros || [])
    const mayoria = isRecogidas ? computeMajorityExit(allPax) : null

    const llegadas: string[] = []
    for (const m of moviles) {
      const ll = formatTimeShort(m.hora_llegada_estimada)
      if (ll && !llegadas.includes(ll)) llegadas.push(ll)
    }

    const headerRight = isRecogidas
      ? (llegadas.length > 0
          ? `<span style="display:inline-block;background-color:#EFF6FF;border:1px solid #BFDBFE;color:#103778;font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;">Llegada ${escapeHtml(llegadas.join(' / '))}</span>`
          : '')
      : `<span style="display:inline-block;background-color:#EFF6FF;border:1px solid #BFDBFE;color:#103778;font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px;">Desde ${escapeHtml(sedeNombre)}</span>`

    const headerLeft = isRecogidas
      ? `Ingreso ${escapeHtml(horaBloque)}`
      : `Zarpe ${escapeHtml(horaBloque)}${isNextDayBlock ? '*' : ''}`

    const movilesHtml = moviles.map((movil) => {
      const driverBadge = [movil.conductor_nombre, movil.vehiculo_patente].filter(Boolean).join(' · ')
      const paxSorted = [...(movil.pasajeros || [])].sort((a, b) => (a.orden || 999) - (b.orden || 999))

      const rowsHtml = paxSorted.map((pax, idx) => {
        const bgRow = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'
        const horaSalidaShort = formatTimeShort(pax.hora_salida)
        const isNext = Boolean(pax.salida_dia_siguiente) || (!isRecogidas && isNextDayBlock)
        if (isNext && (horaSalidaShort || !isRecogidas)) hasNextDayExit = true

        const salidaLabel = horaSalidaShort ? `${horaSalidaShort}${isNext ? '*' : ''}` : 'Por confirmar'
        const isDiff = isRecogidas && Boolean(mayoria) && Boolean(horaSalidaShort) && salidaLabel !== mayoria
        if (isDiff) hasDifferentExit = true

        if (isRecogidas) {
          const salidaBg = isDiff ? '#FEF3C7' : bgRow
          const salidaColor = isDiff ? '#92400E' : '#111827'
          return `
            <tr style="background-color:${bgRow};">
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;text-align:center;color:#64748B;font-size:12px;font-weight:600;">${idx + 1}</td>
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;color:#111827;font-size:12px;font-weight:500;">${escapeHtml(pax.nombre)}</td>
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;text-align:center;color:#0F274A;font-size:12px;font-weight:700;white-space:nowrap;">${escapeHtml(formatTimeShort(pax.hora_recogida) || '--:--')}</td>
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;text-align:center;background-color:${salidaBg};color:${salidaColor};font-size:12px;font-weight:700;white-space:nowrap;">${escapeHtml(salidaLabel)}</td>
            </tr>`
        } else {
          const zarpeTime = `${formatTimeShort(movil.hora_zarpe) || horaBloque}${isNext ? '*' : ''}`
          return `
            <tr style="background-color:${bgRow};">
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;text-align:center;color:#64748B;font-size:12px;font-weight:600;">${idx + 1}</td>
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;color:#111827;font-size:12px;font-weight:500;">${escapeHtml(pax.nombre)}</td>
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;color:#334155;font-size:12px;">${escapeHtml(pax.comuna || 'Sin sector')}</td>
              <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;text-align:center;color:#0F274A;font-size:12px;font-weight:700;white-space:nowrap;">${escapeHtml(zarpeTime)}</td>
            </tr>`
        }
      }).join('')

      const tableHead = isRecogidas
        ? `<tr style="background-color:#0F274A;color:#FFFFFF;font-size:10px;text-transform:uppercase;letter-spacing:0.04em;">
            <th style="padding:7px 8px;text-align:center;width:36px;">N°</th>
            <th style="padding:7px 8px;text-align:left;">PASAJERO</th>
            <th style="padding:7px 8px;text-align:center;width:82px;">RECOGIDA</th>
            <th style="padding:7px 8px;text-align:center;width:88px;">SALIDA</th>
          </tr>`
        : `<tr style="background-color:#0F274A;color:#FFFFFF;font-size:10px;text-transform:uppercase;letter-spacing:0.04em;">
            <th style="padding:7px 8px;text-align:center;width:36px;">N°</th>
            <th style="padding:7px 8px;text-align:left;">PASAJERO</th>
            <th style="padding:7px 8px;text-align:left;width:135px;">SECTOR / COMUNA</th>
            <th style="padding:7px 8px;text-align:center;width:72px;">ZARPE</th>
          </tr>`

      const airportStartRow = !isRecogidas
        ? `<tr style="background-color:#EFF6FF;color:#103778;font-size:11px;font-weight:700;">
            <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;"></td>
            <td colspan="2" style="padding:7px 8px;border-bottom:1px solid #E5E7EB;"><span style="color:#B91C1C;">&#9992;</span> ${escapeHtml(sedeNombre)} · Inicio de ruta</td>
            <td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;text-align:center;font-weight:800;white-space:nowrap;">${escapeHtml(formatTimeShort(movil.hora_zarpe) || horaBloque)}${isNextDayBlock ? '*' : ''}</td>
          </tr>`
        : ''

      const airportEndRow = isRecogidas
        ? `<tr style="background-color:#EFF6FF;color:#103778;font-size:11px;font-weight:700;">
            <td style="padding:7px 8px;"></td>
            <td style="padding:7px 8px;"><span style="color:#B91C1C;">&#9992;</span> ${escapeHtml(sedeNombre)} · Fin de ruta</td>
            <td style="padding:7px 8px;text-align:center;font-weight:800;white-space:nowrap;">${escapeHtml(formatTimeShort(movil.hora_llegada_estimada) || '--:--')}</td>
            <td style="padding:7px 8px;"></td>
          </tr>`
        : ''

      return `
        <div style="margin-bottom:14px;">
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:5px;">
            <tr>
              <td style="font-size:12px;font-weight:800;color:#B91C1C;">${escapeHtml(movil.etiqueta_movil)}</td>
              <td style="font-size:11px;color:#64748B;font-weight:600;text-align:right;">${escapeHtml(driverBadge)}</td>
            </tr>
          </table>
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #E2E8F0;border-radius:6px;overflow:hidden;">
            <thead>${tableHead}</thead>
            <tbody>
              ${airportStartRow}
              ${rowsHtml}
              ${airportEndRow}
            </tbody>
          </table>
        </div>`
    }).join('')

    return `
      <div style="background-color:#FFFFFF;border:1px solid #DCE3EE;border-top:3px solid #103778;border-radius:10px;padding:16px 18px;margin-bottom:16px;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid #EEF2F7;">
          <tr>
            <td style="font-size:16px;font-weight:800;color:#0F274A;">${headerLeft}</td>
            <td style="text-align:right;">${headerRight}</td>
          </tr>
        </table>
        ${movilesHtml}
      </div>`
  })

  // Disposición en 2 columnas compatible con clientes de correo
  let gridRowsHtml = ''
  for (let i = 0; i < blockCardsHtml.length; i += 2) {
    const left = blockCardsHtml[i]
    const right = blockCardsHtml[i + 1] || ''
    gridRowsHtml += `
      <tr>
        <td valign="top" width="50%" style="padding-right:8px;">${left}</td>
        <td valign="top" width="50%" style="padding-left:8px;">${right}</td>
      </tr>`
  }

  const nextDayLine = hasNextDayExit
    ? `<div style="margin-top:4px;font-size:11px;font-weight:700;color:#854D0E;">${escapeHtml(formatNextDayFootnote(board.fecha))}</div>`
    : ''

  const extraNoteLine = extraNote?.trim()
    ? `<div style="margin-top:6px;font-size:12px;color:#713F12;"><strong>Observación:</strong> ${escapeHtml(extraNote.trim())}</div>`
    : ''

  const mainNoteText = isRecogidas
    ? 'Los horarios de recogida son referenciales y pueden presentar ajustes menores según el tránsito. Ante cualquier consulta, contacte a nuestra central de operaciones.'
    : 'Los horarios de zarpe pueden ajustarse según la operación del terminal. Ante cualquier cambio, coordine directamente con nuestra central de operaciones.'

  const legendCell = isRecogidas && hasDifferentExit
    ? `<td valign="middle" width="34%" style="padding-left:10px;">
        <div style="background-color:#FFFFFF;border:1px solid #DCE3EE;border-radius:8px;padding:12px 14px;font-size:12px;color:#334155;">
          <span style="display:inline-block;width:14px;height:14px;background-color:#FEF3C7;border:1px solid #D97706;vertical-align:middle;margin-right:8px;border-radius:2px;"></span>
          <span style="vertical-align:middle;">Salida en horario distinto al del bloque</span>
        </div>
      </td>`
    : ''

  const badgeTipo = isRecogidas ? 'PROGRAMACIÓN DIARIA · RECOGIDAS' : 'PROGRAMACIÓN DIARIA · ZARPES'

  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(defaultSubject)}</title>
  </head>
  <body style="margin:0;padding:16px;background-color:#F4F6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:980px;margin:0 auto;">
      <tr>
        <td>
          <!-- Cabecera Ejecutiva Neira Transportes -->
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #DCE3EE;border-radius:10px;overflow:hidden;margin-bottom:18px;">
            <tr>
              <td width="40%" style="height:5px;background-color:#B91C1C;font-size:0;line-height:0;">&nbsp;</td>
              <td width="60%" style="height:5px;background-color:#103778;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td colspan="2" style="padding:16px 20px;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td valign="middle" width="110" style="padding-right:14px;">
                      <img src="${logoUrl}" alt="Neira Transportes" width="96" style="display:block;max-height:60px;width:auto;border:0;" />
                    </td>
                    <td valign="middle">
                      <div style="display:inline-block;background-color:#FEF2F2;border:1px solid #FECACA;color:#B91C1C;font-size:10px;font-weight:800;letter-spacing:0.05em;padding:2px 8px;border-radius:999px;margin-bottom:5px;">${badgeTipo}</div>
                      <div style="font-size:18px;font-weight:800;color:#0F274A;letter-spacing:-0.01em;text-transform:uppercase;line-height:1.2;">${escapeHtml(titulo)}</div>
                      <div style="font-size:13px;color:#475569;margin-top:4px;font-weight:500;">${escapeHtml(subtitulo)}</div>
                    </td>
                    <td valign="middle" style="text-align:right;white-space:nowrap;padding-left:14px;">
                      <div style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px 12px;display:inline-block;text-align:right;">
                        <div style="font-size:12px;font-weight:800;color:#0F274A;">${escapeHtml(board.cliente_nombre)}</div>
                        <div style="font-size:11px;color:#64748B;margin-top:2px;font-weight:600;">${sortedKeys.length} ${isRecogidas ? 'ingreso(s)' : 'zarpe(s)'} · ${totalMoviles} móvil(es) · ${totalPasajeros} pax</div>
                      </div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <!-- Tarjetas -->
          <table width="100%" cellpadding="0" cellspacing="0" border="0">
            ${gridRowsHtml}
          </table>

          <!-- Pie / Nota Importante + Leyenda -->
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:4px;">
            <tr>
              <td valign="middle" width="${legendCell ? '66%' : '100%'}">
                <div style="background-color:#FEF9E7;border:1px solid #EAB308;border-left:4px solid #CA8A04;border-radius:8px;padding:12px 14px;font-size:12px;color:#713F12;line-height:1.45;">
                  <div><strong>&#9888; INFORMACIÓN DE SERVICIO ·</strong> ${escapeHtml(mainNoteText)}</div>
                  ${nextDayLine}
                  ${extraNoteLine}
                </div>
              </td>
              ${legendCell}
            </tr>
          </table>

          <div style="text-align:center;font-size:11px;color:#64748B;margin-top:16px;">
            <strong style="color:#0F274A;">Neira Transportes</strong> · Transporte Corporativo de Personal ·
            <a href="https://app.neiratransportes.cl" style="color:#B91C1C;text-decoration:none;font-weight:700;">Ver en Portal Clientes</a>
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`

  return { html, defaultSubject }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const resendApiKey = Deno.env.get('RESEND_API_KEY')
    const resendFromEmail = Deno.env.get('RESEND_FROM_EMAIL') || 'Neira Transportes <operaciones@neiratransportes.cl>'

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error('Variables SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY no configuradas.')
    }
    if (!resendApiKey) {
      throw new Error('RESEND_API_KEY no está configurada en los secretos de Supabase.')
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // 1. Verificar JWT y rol del solicitante
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'No autorizado: token requerido.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const jwtToken = authHeader.replace(/^Bearer\s+/i, '').trim()
    const { data: callerAuth, error: callerAuthErr } = await supabase.auth.getUser(jwtToken)
    if (callerAuthErr || !callerAuth?.user) {
      return new Response(JSON.stringify({ error: 'Sesión inválida o expirada.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: callerProfile, error: profileErr } = await supabase
      .from('perfiles')
      .select('id, rol, estado')
      .eq('auth_user_id', callerAuth.user.id)
      .maybeSingle()

    if (profileErr || !callerProfile || callerProfile.estado !== 'activo') {
      return new Response(JSON.stringify({ error: 'Perfil no autorizado o inactivo.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (!['ADMIN', 'OPERACIONES', 'DISPATCHER'].includes(callerProfile.rol)) {
      return new Response(JSON.stringify({ error: 'Solo ADMIN, OPERACIONES o DISPATCHER pueden enviar programaciones por correo.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 2. Validar payload
    const body = await req.json()
    const { cliente_id, fecha, tipo, destinatarios, asunto, nota_extra } = body as {
      cliente_id: string
      fecha: string
      tipo: 'recogidas' | 'zarpes'
      destinatarios?: string[]
      asunto?: string
      nota_extra?: string
    }

    if (!cliente_id || !fecha || !['recogidas', 'zarpes'].includes(tipo)) {
      return new Response(JSON.stringify({ error: 'Parámetros requeridos: cliente_id, fecha y tipo (recogidas|zarpes).' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 3. Leer tablero real desde la base de datos (sin dirección domiciliaria por privacidad)
    const { data: boardData, error: boardErr } = await supabase.rpc('get_daily_schedule_board', {
      p_cliente_id: cliente_id,
      p_fecha: fecha,
      p_tipo: tipo,
    })

    if (boardErr || !boardData) {
      throw new Error(`No se pudo consultar el tablero diario: ${boardErr?.message || 'sin datos'}`)
    }

    const board = boardData as DailyBoardPayload
    if (!board.viajes || board.viajes.length === 0) {
      return new Response(
        JSON.stringify({ error: 'No hay móviles guardados para esta fecha y tipo. Guarda la programación antes de enviar el correo.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 4. Resolver lista final de destinatarios válidos
    const rawList = Array.isArray(destinatarios) && destinatarios.length > 0
      ? destinatarios
      : (board.emails_notificacion?.length > 0
          ? board.emails_notificacion
          : (board.contacto_email ? [board.contacto_email] : []))

    const cleanRecipients = [...new Set(
      rawList
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )]

    if (cleanRecipients.length === 0) {
      return new Response(
        JSON.stringify({ error: 'No hay correos destinatarios configurados para este cliente. Agrégalos en Clientes y Tarifas o en el diálogo de envío.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 5. Renderizar HTML y enviar vía Resend API
    const { html, defaultSubject } = renderScheduleEmailHtml(board, nota_extra)
    const finalSubject = asunto?.trim() || defaultSubject

    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFromEmail,
        to: cleanRecipients,
        subject: finalSubject,
        html,
      }),
    })

    const resendJson = await resendResponse.json().catch(() => ({}))

    if (!resendResponse.ok) {
      const errMsg = resendJson?.message || resendJson?.error || `HTTP ${resendResponse.status} desde Resend (remitente: ${resendFromEmail})`
      await supabase.from('envios_programacion').insert({
        cliente_corporativo_id: cliente_id,
        fecha,
        tipo,
        asunto: finalSubject,
        destinatarios: cleanRecipients,
        estado: 'error',
        error_detalle: errMsg,
        enviado_por_perfil_id: callerProfile.id,
      })

      return new Response(JSON.stringify({ error: errMsg }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 6. Registrar auditoría de envío exitoso
    const resendId = resendJson?.id || null
    await supabase.from('envios_programacion').insert({
      cliente_corporativo_id: cliente_id,
      fecha,
      tipo,
      asunto: finalSubject,
      destinatarios: cleanRecipients,
      estado: 'enviado',
      resend_message_id: resendId,
      enviado_por_perfil_id: callerProfile.id,
    })

    return new Response(
      JSON.stringify({
        success: true,
        resend_message_id: resendId,
        destinatarios: cleanRecipients,
        asunto: finalSubject,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('send-schedule-email error:', message)
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
