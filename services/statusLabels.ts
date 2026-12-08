/** Nombres visibles de Status y Sub-Status (mismos términos del catálogo operativo de A&F). */
export const statusLabels: Record<string, string> = {
  PENDIENTE_INSCRIPCION: 'Pendiente de inscripción', INSCRITO: 'Inscrito', HOMOLOGADO: 'Homologado',
};

export const substatusLabels: Record<string, string> = {
  REGISTRADO: 'Sin asignar', ASIGNADO_EJECUTIVA: 'Asignado a ejecutiva',
  EN_COORDINACION: 'En coordinación', CONFIRMARON_PARTICIPACION: 'Confirmaron participación', CERTIFICADO_EXISTENTE: 'Cuentan con certificados',
  DATOS_INCOMPLETOS: 'Datos no corresponden', NO_ES_PROVEEDOR: 'No son proveedores', NO_UBICADO: 'No ubicado', NO_RESPONDE: 'No responde',
  DESESTIMADO: 'Desestimado', NO_PARTICIPA: 'No participa', PAGO_CONFIRMADO: 'Pagó',
  FORMULARIO_ENVIADO: 'Se envió formulario', FORMULARIO_DEVUELTO: 'Devolvió formulario', INSPECTOR_ASIGNADO: 'Inspector asignado',
  VISITA_EN_COORDINACION: 'Visita en coordinación', VISITA_REPROGRAMADA: 'Visita reprogramada', NO_UBICADO_VISITA: 'No ubicado (visita)',
  VISITA_DESESTIMADA: 'Visita desestimada', VISITA_REALIZADA: 'Visita realizada', PENDIENTE_ENTREGABLES: 'Pendiente de entregables',
  LEVANTAMIENTO_OBSERVACIONES: 'Levantamiento de observaciones', VIGENTE: 'Vigente', POR_VENCER: 'Por vencer', VENCIDO: 'Vencido',
};

function fallback(code: string) {
  const text = code.replace(/_/g, ' ').toLocaleLowerCase('es-PE');
  return text.charAt(0).toLocaleUpperCase('es-PE') + text.slice(1);
}

export function statusLabel(code: string | null | undefined) {
  if (!code) return '';
  return statusLabels[code] ?? fallback(code);
}

export function substatusLabel(code: string | null | undefined) {
  if (!code) return '';
  return substatusLabels[code] ?? fallback(code);
}
