import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { authenticateRequest, canAccessCompany, requireRoles } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../types.js';
import { buildOperationalReport, listOperationalReportUsers, operationalReportTitles, operationalReportTypes, type OperationalReportType } from '../operational-reports.js';
import { buildOperationalWorkbook } from '../report-workbook.js';

export const reportsRouter = Router();
reportsRouter.use(authenticateRequest);

async function scopedProcess(request: AuthenticatedRequest, processId: string) {
  const result = await pool.query(`SELECT id,company_id,executive_id FROM homologation_processes WHERE id=$1`, [processId]);
  if (!result.rowCount) return { error: 'Proceso no encontrado.' } as const;
  const process = result.rows[0];
  if (!canAccessCompany(request.user, process.company_id)) return { error: 'Proceso fuera de tu alcance.' } as const;
  if (request.user.role === 'ejecutiva') {
    const assigned = await pool.query(`SELECT 1 FROM providers p JOIN provider_assignments a ON a.provider_id=p.id
      WHERE p.process_id=$1 AND a.assignment_role='ejecutiva' AND a.assigned_user_id=$2 AND a.released_at IS NULL LIMIT 1`, [processId, request.user.id]);
    if (!assigned.rowCount) return { error: 'Proceso fuera de tu alcance.' } as const;
  }
  return { process } as const;
}

reportsRouter.get('/dashboard', async (request, response) => {
  const parsed = z.string().min(1).safeParse(request.query.processId);
  if (!parsed.success) return response.status(400).json({ error: 'Debes indicar un proceso.' });
  const scope = await scopedProcess(request as AuthenticatedRequest, parsed.data); if ('error' in scope) return response.status(scope.error === 'Proceso no encontrado.' ? 404 : 403).json(scope);
  const executiveId = (request as AuthenticatedRequest).user.role === 'ejecutiva' ? (request as AuthenticatedRequest).user.id : null;
  const [counts, certificates] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE workflow_status='HOMOLOGADO' AND workflow_substatus='VIGENTE')::int AS homologados,
      COUNT(*) FILTER (WHERE workflow_status='INSCRITO')::int AS inscritos,
      COUNT(*) FILTER (WHERE workflow_status='PENDIENTE_INSCRIPCION')::int AS pendientes,
      COUNT(*) FILTER (WHERE workflow_substatus IN ('NO_RESPONDE','NO_UBICADO','NO_UBICADO_VISITA'))::int AS sin_respuesta,
      COUNT(*) FILTER (WHERE workflow_substatus='NO_PARTICIPA')::int AS no_participan,
      COUNT(*) FILTER (WHERE workflow_substatus='DATOS_INCOMPLETOS')::int AS datos_incompletos,
      COUNT(*) FILTER (WHERE workflow_substatus IN ('DESESTIMADO','VISITA_DESESTIMADA'))::int AS desestimados,
      COUNT(*) FILTER (WHERE workflow_substatus='NO_ES_PROVEEDOR')::int AS no_son_proveedores
      FROM providers p WHERE process_id=$1 AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM provider_assignments a WHERE a.provider_id=p.id AND a.assignment_role='ejecutiva' AND a.assigned_user_id=$2 AND a.released_at IS NULL))`, [parsed.data, executiveId]),
    pool.query(`SELECT COUNT(*) FILTER (WHERE expires_on BETWEEN current_date AND current_date + 45)::int AS por_vencer,
      COUNT(*) FILTER (WHERE expires_on < current_date)::int AS vencidos FROM provider_certificates c JOIN providers p ON p.id=c.provider_id WHERE p.process_id=$1 AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM provider_assignments a WHERE a.provider_id=p.id AND a.assignment_role='ejecutiva' AND a.assigned_user_id=$2 AND a.released_at IS NULL))`, [parsed.data, executiveId]),
  ]);
  response.json({ ...counts.rows[0], ...certificates.rows[0] });
});

reportsRouter.get('/status', async (request, response) => {
  const processId = z.string().min(1).safeParse(request.query.processId);
  if (!processId.success) return response.status(400).json({ error: 'Debes indicar un proceso.' });
  const authenticated = request as AuthenticatedRequest;
  const scope = await scopedProcess(authenticated, processId.data);
  if ('error' in scope) return response.status(scope.error === 'Proceso no encontrado.' ? 404 : 403).json(scope);
  const executiveId = authenticated.user.role === 'ejecutiva' ? authenticated.user.id : null;
  const inspectorId = authenticated.user.role === 'inspector' ? authenticated.user.id : null;
  const result = await pool.query(`
    SELECT p.id,p.tax_id AS "ruc",p.legal_name AS "razonSocial",
      COALESCE(certificate.document_type,documents.document_types,'') AS "tipoDocumento",
      COALESCE(filter_one.attribute_value,'') AS "filtro1",
      COALESCE(filter_two.attribute_value,'') AS "filtro2",
      p.workflow_status AS "estado",p.workflow_substatus AS "subestado",
      COALESCE(certificate.opinion,'') AS "dictamen",certificate.score::float8 AS "puntajeFinalPonderado",
      certificate.issued_on::text AS "fechaEmision",certificate.expires_on::text AS "fechaVencimiento",
      CASE WHEN certificate.expires_on IS NULL THEN NULL ELSE (certificate.expires_on-current_date)::int END AS "diasPorVencer",
      CONCAT_WS(', ',NULLIF(documents.deliverables,''),NULLIF(certificate.document_type,'')) AS "entregables",
      COALESCE(certificate.modules,'') AS "modulos",
      COALESCE(certificate.module_scores,'{}'::jsonb) AS "puntajesModulos",
      documents.deliverable_documents AS "documentosEntregables"
    FROM providers p
    LEFT JOIN LATERAL (SELECT attribute_value FROM provider_attributes WHERE provider_id=p.id AND attribute_key='filtro_1' LIMIT 1) filter_one ON true
    LEFT JOIN LATERAL (SELECT attribute_value FROM provider_attributes WHERE provider_id=p.id AND attribute_key='filtro_2' LIMIT 1) filter_two ON true
    LEFT JOIN LATERAL (SELECT document_type,opinion,score,issued_on,expires_on,COALESCE((SELECT string_agg(COALESCE(module->>'nombre',module->>'name',module::text),', ') FROM jsonb_array_elements(COALESCE(modules,'[]'::jsonb)) module),'') AS modules,(SELECT jsonb_object_agg(COALESCE(module->>'nombre',module->>'name'),CASE WHEN jsonb_typeof(module->'puntaje')='number' THEN module->'puntaje' WHEN (module->>'puntaje') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN to_jsonb((module->>'puntaje')::numeric) ELSE 'null'::jsonb END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(modules)='array' THEN modules ELSE '[]'::jsonb END) module WHERE jsonb_typeof(module)='object' AND COALESCE(module->>'nombre',module->>'name') IS NOT NULL) AS module_scores FROM provider_certificates WHERE provider_id=p.id ORDER BY expires_on DESC,created_at DESC LIMIT 1) certificate ON true
    LEFT JOIN LATERAL (
      SELECT string_agg(category,', ' ORDER BY created_at DESC) AS document_types,
        string_agg(original_name,', ' ORDER BY created_at DESC) AS deliverables,
        COALESCE(json_agg(json_build_object('id',id,'originalName',original_name,'mimeType',mime_type,'byteSize',byte_size) ORDER BY created_at DESC),'[]'::json) AS deliverable_documents
      FROM provider_documents WHERE provider_id=p.id
    ) documents ON true
    WHERE p.process_id=$1 AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM provider_assignments a WHERE a.provider_id=p.id AND a.assignment_role='ejecutiva' AND a.assigned_user_id=$2 AND a.released_at IS NULL)) AND ($3::text IS NULL OR p.assigned_inspector_id=$3)
    ORDER BY p.legal_name`, [processId.data, executiveId, inspectorId]);
  response.json({ rows: result.rows });
});

const reportType = z.enum(operationalReportTypes);
const operationalQuery = z.object({ processId: z.string().min(1), type: reportType, userId: z.string().min(1).optional() });

const ALL_PROCESSES = 'todos';
const generalReportRoles = new Set(['administradora', 'jefe_inspecciones']);

/** Procesos visibles para el usuario (para reportes «en general», de todos los clientes). */
async function accessibleProcessIds(request: AuthenticatedRequest) {
  const result = request.user.role === 'administradora'
    ? await pool.query(`SELECT id FROM homologation_processes`)
    : await pool.query(`SELECT id FROM homologation_processes WHERE company_id=ANY($1::text[])`, [request.user.empresaIds]);
  return result.rows.map((row) => String(row.id));
}

async function resolveOperationalReport(request: AuthenticatedRequest) {
  const parsed = operationalQuery.safeParse(request.query);
  if (!parsed.success) return { error: 'Debes indicar proceso y tipo de reporte válidos.', status: 400 } as const;
  if (parsed.data.processId === ALL_PROCESSES) {
    if (parsed.data.type !== 'inspecciones' || !generalReportRoles.has(request.user.role)) return { error: 'Este reporte requiere elegir un proceso.', status: 400 } as const;
    const processIds = await accessibleProcessIds(request);
    const report = await buildOperationalReport(pool, 'inspecciones', processIds, null, parsed.data.userId || null);
    return { parsed: parsed.data, executiveId: null, report, general: true } as const;
  }
  const scope = await scopedProcess(request, parsed.data.processId);
  if ('error' in scope) return { error: scope.error, status: scope.error === 'Proceso no encontrado.' ? 404 : 403 } as const;
  const executiveId = request.user.role === 'ejecutiva' ? request.user.id : null;
  const userId = executiveId || (request.user.role === 'inspector' ? request.user.id : null) || parsed.data.userId || null;
  const report = await buildOperationalReport(pool, parsed.data.type as OperationalReportType, parsed.data.processId, executiveId, userId);
  return { parsed: parsed.data, executiveId, report, general: false } as const;
}

reportsRouter.get('/operational/preview/users', async (request, response) => {
  const processId = z.string().min(1).safeParse(request.query.processId);
  if (!processId.success) return response.status(400).json({ error: 'Debes indicar un proceso.' });
  const authenticated = request as AuthenticatedRequest;
  const scope = await scopedProcess(authenticated, processId.data);
  if ('error' in scope) return response.status(scope.error === 'Proceso no encontrado.' ? 404 : 403).json(scope);
  const executiveId = authenticated.user.role === 'ejecutiva' ? authenticated.user.id : null;
  response.json({ users: await listOperationalReportUsers(pool, processId.data, executiveId) });
});

reportsRouter.get('/operational/preview', async (request, response) => {
  const resolved = await resolveOperationalReport(request as AuthenticatedRequest);
  if ('error' in resolved) return response.status(resolved.status ?? 500).json({ error: resolved.error });
  response.json(resolved.report);
});

reportsRouter.get('/operational/export', async (request, response) => {
  const resolved = await resolveOperationalReport(request as AuthenticatedRequest);
  if ('error' in resolved) return response.status(resolved.status ?? 500).json({ error: resolved.error });
  const requestedColumns = typeof request.query.columns === 'string' ? request.query.columns.split(',').filter(Boolean) : resolved.report.columns.map((column) => column.key);
  const allowedColumns = new Set(resolved.report.columns.map((column) => column.key));
  const selectedColumns = requestedColumns.filter((key) => allowedColumns.has(key));
  if (!selectedColumns.length) return response.status(400).json({ error: 'Selecciona al menos una columna.' });
  const search = typeof request.query.search === 'string' ? request.query.search.trim().toLocaleLowerCase('es-PE') : '';
  const rows = search ? resolved.report.rows.filter((row) => selectedColumns.some((key) => String(row[key] ?? '').toLocaleLowerCase('es-PE').includes(search))) : resolved.report.rows;
  const context = resolved.general ? { rows: [{ trade_name: 'Todos los clientes', code: 'General' }] } : await pool.query(`SELECT c.trade_name,h.code FROM homologation_processes h JOIN companies c ON c.id=h.company_id WHERE h.id=$1`, [resolved.parsed.processId]);
  const title = operationalReportTitles[resolved.report.type];
  const bytes = await buildOperationalWorkbook({ ...resolved.report, rows }, selectedColumns, { title, company: String(context.rows[0]?.trade_name || ''), process: String(context.rows[0]?.code || '') });
  response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  response.setHeader('Content-Disposition', `attachment; filename="${resolved.report.type}-${resolved.parsed.processId}.xlsx"`);
  response.send(bytes);
});

const workbookBody = z.object({
  title: z.string().min(1).max(80),
  processId: z.string().min(1).optional(),
  fileName: z.string().min(1).max(120).optional(),
  columns: z.array(z.object({ key: z.string().min(1).max(80), label: z.string().min(1).max(120), kind: z.enum(['text', 'date', 'number', 'currency']), width: z.number().min(4).max(80) })).min(1).max(80),
  rows: z.array(z.record(z.string(), z.unknown())).max(20000),
});
/** Excel con la identidad de A&F (logo, colores) para tablas que se arman en pantalla. */
reportsRouter.post('/workbook', async (request, response) => {
  const parsed = workbookBody.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'Datos de exportación inválidos.' });
  let company = '', processCode = '';
  if (parsed.data.processId) {
    const scope = await scopedProcess(request as AuthenticatedRequest, parsed.data.processId);
    if ('error' in scope) return response.status(scope.error === 'Proceso no encontrado.' ? 404 : 403).json(scope);
    const context = await pool.query(`SELECT c.trade_name,h.code FROM homologation_processes h JOIN companies c ON c.id=h.company_id WHERE h.id=$1`, [parsed.data.processId]);
    company = String(context.rows[0]?.trade_name || ''); processCode = String(context.rows[0]?.code || '');
  }
  const { columns, rows, title } = parsed.data;
  const bytes = await buildOperationalWorkbook({ type: 'directorio', columns, rows }, columns.map((column) => column.key), { title, company, process: processCode });
  const fileName = (parsed.data.fileName || title).toLocaleLowerCase('es-PE').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reporte';
  response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  response.setHeader('Content-Disposition', `attachment; filename="${fileName}.xlsx"`);
  response.send(bytes);
});

const productivityQuery = z.object({ processId: z.string().min(1), from: z.string().date(), to: z.string().date() }).refine((value) => value.to >= value.from, { path: ['to'], message: 'La fecha final debe ser posterior a la inicial.' });
reportsRouter.get('/productivity', requireRoles('administradora'), async (request, response) => {
  const parsed = productivityQuery.safeParse(request.query);
  if (!parsed.success) return response.status(400).json({ error: 'Debes indicar un proceso y un período válidos.' });
  const scope = await scopedProcess(request as AuthenticatedRequest, parsed.data.processId); if ('error' in scope) return response.status(scope.error === 'Proceso no encontrado.' ? 404 : 403).json(scope);
  const values = [parsed.data.processId, parsed.data.from, parsed.data.to];
  const [executives, assignments, metrics, stageTimes] = await Promise.all([
    pool.query(`SELECT u.id,u.name,COUNT(p.id)::int AS current_portfolio,
      COUNT(p.id) FILTER (WHERE p.workflow_status<>'HOMOLOGADO')::int AS pending
      FROM users u JOIN user_companies uc ON uc.user_id=u.id
      LEFT JOIN provider_assignments a ON a.assigned_user_id=u.id AND a.assignment_role='ejecutiva' AND a.released_at IS NULL
      LEFT JOIN providers p ON p.id=a.provider_id AND p.process_id=$1
      WHERE uc.company_id=$2 AND u.role='ejecutiva' AND u.active=true GROUP BY u.id,u.name ORDER BY u.name`, [parsed.data.processId, scope.process.company_id]),
    pool.query(`SELECT a.assigned_user_id,COUNT(*)::int AS assigned_in_period
      FROM provider_assignments a JOIN providers p ON p.id=a.provider_id
      WHERE p.process_id=$1 AND a.assignment_role='ejecutiva' AND a.assigned_at >= $2::date AND a.assigned_at < $3::date + interval '1 day'
      GROUP BY a.assigned_user_id`, values),
    pool.query(`SELECT a.assigned_user_id,
      COUNT(*) FILTER (WHERE h.transition_code='INICIAR_COORDINACION')::int AS contacts,
      COUNT(*) FILTER (WHERE h.transition_code='ENVIAR_FORMULARIO')::int AS forms_sent,
      COUNT(*) FILTER (WHERE h.transition_code='RECIBIR_FORMULARIO')::int AS forms_returned,
      COUNT(*) FILTER (WHERE h.transition_code='PROGRAMAR_VISITA')::int AS visits_coordinated,
      COUNT(*) FILTER (WHERE h.transition_code IN ('EMITIR_ENTREGABLE','REGISTRAR_CERTIFICADO_EXISTENTE'))::int AS homologated
      FROM provider_status_history h JOIN providers p ON p.id=h.provider_id
      JOIN provider_assignments a ON a.provider_id=h.provider_id AND a.assignment_role='ejecutiva'
        AND h.created_at>=a.assigned_at AND (a.released_at IS NULL OR h.created_at<a.released_at)
      WHERE p.process_id=$1 AND h.created_at >= $2::date AND h.created_at < $3::date + interval '1 day'
      GROUP BY a.assigned_user_id`, values),
    pool.query(`WITH ordered AS (
        SELECT h.provider_id,h.from_step,h.created_at,lead(h.created_at) OVER(PARTITION BY h.provider_id ORDER BY h.created_at) AS next_at
        FROM provider_status_history h JOIN providers p ON p.id=h.provider_id WHERE p.process_id=$1
      ) SELECT a.assigned_user_id,o.from_step,ROUND(AVG(EXTRACT(EPOCH FROM (o.next_at-o.created_at))/3600)::numeric,2) AS average_hours
      FROM ordered o JOIN provider_assignments a ON a.provider_id=o.provider_id AND a.assignment_role='ejecutiva'
        AND o.created_at>=a.assigned_at AND (a.released_at IS NULL OR o.created_at<a.released_at)
      WHERE o.next_at IS NOT NULL AND o.created_at >= $2::date AND o.created_at < $3::date + interval '1 day'
      GROUP BY a.assigned_user_id,o.from_step`, values),
  ]);
  const assignmentMap = new Map(assignments.rows.map((row) => [String(row.assigned_user_id), Number(row.assigned_in_period)]));
  const metricMap = new Map(metrics.rows.map((row) => [String(row.assigned_user_id), row]));
  const timeMap = new Map<string, Record<string, number>>();
  for (const row of stageTimes.rows) timeMap.set(String(row.assigned_user_id), { ...(timeMap.get(String(row.assigned_user_id)) || {}), [`paso_${row.from_step}`]: Number(row.average_hours) });
  response.json({ from: parsed.data.from, to: parsed.data.to, rows: executives.rows.map((executive) => {
    const metric = metricMap.get(String(executive.id)) || {};
    return { executiveId: executive.id, executiveName: executive.name, currentPortfolio: Number(executive.current_portfolio), assignedInPeriod: assignmentMap.get(String(executive.id)) || 0, contacts: Number(metric.contacts || 0), formsSent: Number(metric.forms_sent || 0), formsReturned: Number(metric.forms_returned || 0), visitsCoordinated: Number(metric.visits_coordinated || 0), homologated: Number(metric.homologated || 0), pending: Number(executive.pending), averageHoursByStep: timeMap.get(String(executive.id)) || {} };
  }) });
});
