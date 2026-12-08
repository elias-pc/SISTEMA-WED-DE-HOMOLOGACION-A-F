import { substatusLabel } from '../../services/statusLabels';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../services/api';
import type { AuthUser, CambioDatoProveedor, ConfiguracionHomologacion, ExpedienteProveedor, HistorialFlujo, Proveedor, TransicionDisponible } from '../../types';
import { useAuth } from '../../src/auth/AuthContext';
import ProviderDataEditor from './ProviderDataEditor';

interface Props {
  provider: Proveedor;
  companyId: string;
  configuration: ConfiguracionHomologacion;
  onChanged: (provider: Proveedor) => void;
  onClose: () => void;
}

const labels: Record<string, string> = {
  ejecutivaId: 'Ejecutiva asignada', inspectorId: 'Inspector asignado', motivo: 'Motivo', banco: 'Banco', monto: 'Monto', modalidad: 'Modalidad de pago', fechaPago: 'Fecha de pago', numeroOperacion: 'N.° de operación', numeroFactura: 'N.° de factura', formulario: 'Formulario enviado', documentosConformes: 'Documentos conformes', fechaVisita: 'Fecha y hora de visita', modalidadVisita: 'Modalidad de visita', informeVisita: 'Informe de visita', tipoDocumento: 'Tipo de documento', dictamen: 'Dictamen', puntaje: 'Puntaje', fechaEmision: 'Fecha de emisión', fechaVencimiento: 'Fecha de vencimiento', alcance: 'Alcance',
};

function printable(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function inputType(field: string) {
  if (field.startsWith('fecha')) return 'date';
  if (field === 'monto' || field === 'puntaje') return 'number';
  return 'text';
}


function addDays(dateValue: string, days: number) {
  const date = new Date(`${dateValue}T00:00:00Z`);
  if (Number.isNaN(date.valueOf())) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function ProviderWorkbench({ provider, companyId, configuration, onChanged, onClose }: Props) {
  const [workflow, setWorkflow] = useState<{ provider: Proveedor; transicionesDisponibles: TransicionDisponible[]; historial: HistorialFlujo[]; cambiosDatos?: CambioDatoProveedor[] } | null>(null);
  const [dossier, setDossier] = useState<ExpedienteProveedor | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [selectedTransition, setSelectedTransition] = useState<TransicionDisponible | null>(null);
  const [fields, setFields] = useState<Record<string, string | boolean>>({});
  const [moduleScores, setModuleScores] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const { user } = useAuth();
  const canEditData = user?.role === 'administradora' || user?.role === 'ejecutiva';
  const [editingData, setEditingData] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [nextWorkflow, nextDossier] = await Promise.all([api.providerWorkflowDetail(provider.id), api.providerDossier(provider.id)]);
    setWorkflow(nextWorkflow); setDossier(nextDossier);
    const needsAssignee = nextWorkflow.transicionesDisponibles.some((transition) => transition.datosObligatorios.includes('ejecutivaId') || transition.datosObligatorios.includes('inspectorId'));
    setUsers(needsAssignee ? (await api.users(companyId)).users : []);
  };

  useEffect(() => {
    const closeWithEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', closeWithEscape);
    return () => { document.removeEventListener('keydown', closeWithEscape); document.body.style.overflow = previousOverflow; };
  }, [onClose]);
  useEffect(() => { void load().catch((error) => setMessage(error instanceof Error ? error.message : 'No se pudo cargar el expediente.')); }, [provider.id, companyId]);

  const selectedUsers = useMemo(() => ({
    executives: users.filter((user) => user.role === 'ejecutiva'),
    inspectors: users.filter((user) => user.role === 'inspector'),
  }), [users]);

  const pickTransition = (transition: TransicionDisponible) => {
    setSelectedTransition(transition);
    setFields(Object.fromEntries(transition.datosObligatorios.map((field) => [field, field === 'documentosConformes' ? false : ''])));
    setModuleScores({});
    setMessage('');
  };

  const submitTransition = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTransition || !workflow) return;
    setBusy(true); setMessage('');
    try {
      const datos: Record<string, unknown> = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, key === 'monto' || key === 'puntaje' ? Number(value) : value]));
      const documentType = configuration.documentTypes.find((item) => item.name === datos.tipoDocumento);
      if (documentType && typeof datos.fechaEmision === 'string') datos.fechaVencimiento = addDays(datos.fechaEmision, documentType.validityDays);
      if (selectedTransition.codigo === 'EMITIR_ENTREGABLE') {
        datos.modulos = configuration.evaluationModules.map((name) => ({ nombre: name, puntaje: moduleScores[name] === '' || moduleScores[name] === undefined ? null : Number(moduleScores[name]) }));
      }
      const result = await api.applyProviderTransition(provider.id, { transicion: selectedTransition.codigo, datos, motivo: typeof fields.motivo === 'string' ? fields.motivo : undefined, version: workflow.provider.flujo?.version });
      onChanged(result.provider); setSelectedTransition(null); await load(); setMessage('Transición registrada y agregada al expediente.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo registrar la transición.'); }
    finally { setBusy(false); }
  };


  const saveWhatsAppPreferences = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); setBusy(true); setMessage('');
    try { await api.updateContactPreferences(provider.id, { whatsappPhone: String(form.get('phone') || ''), whatsappOptIn: form.get('optIn') === 'on', whatsappOptInSource: String(form.get('source') || '') }); await load(); setMessage('Preferencia de WhatsApp registrada. La integración continúa desactivada.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo guardar la preferencia.'); }
    finally { setBusy(false); }
  };

  const renderTransitionField = (field: string) => {
    if (field === 'ejecutivaId' || field === 'inspectorId') return <label key={field}>{labels[field]}<select required value={String(fields[field] || '')} onChange={(event) => setFields((current) => ({ ...current, [field]: event.target.value }))}><option value="">Seleccionar</option>{(field === 'ejecutivaId' ? selectedUsers.executives : selectedUsers.inspectors).map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}</select></label>;
    if (field === 'documentosConformes') return <label key={field} className="checkbox-field"><input type="checkbox" checked={Boolean(fields[field])} onChange={(event) => setFields((current) => ({ ...current, [field]: event.target.checked }))} /> {labels[field]}</label>;
    if (field === 'tipoDocumento') return <label key={field}>{labels[field]}<select required value={String(fields[field] || '')} onChange={(event) => setFields((current) => ({ ...current, [field]: event.target.value }))}><option value="">Seleccionar</option>{configuration.documentTypes.map((item) => <option key={item.name} value={item.name}>{item.name} · {item.validityDays} días</option>)}</select></label>;
    if (field === 'dictamen') return <label key={field}>{labels[field]}<select required value={String(fields[field] || '')} onChange={(event) => setFields((current) => ({ ...current, [field]: event.target.value }))}><option value="">Seleccionar</option>{configuration.opinions.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
    if (field === 'fechaVencimiento' && fields.tipoDocumento && typeof fields.fechaEmision === 'string') {
      const documentType = configuration.documentTypes.find((item) => item.name === fields.tipoDocumento);
      const expiration = documentType ? addDays(fields.fechaEmision, documentType.validityDays) : '';
      return <label key={field}>{labels[field]}<input readOnly value={expiration} aria-describedby="automatic-expiration" /><small id="automatic-expiration" className="secondary-text">Calculada según la vigencia configurada.</small></label>;
    }
    return <label key={field}>{labels[field] || field}<input required type={inputType(field)} step={field === 'monto' || field === 'puntaje' ? '0.01' : undefined} value={String(fields[field] || '')} onChange={(event) => setFields((current) => ({ ...current, [field]: event.target.value }))} /></label>;
  };

  return (
    <div className="deliverables-modal-backdrop" role="presentation" onMouseDown={onClose}>
    <section className="card workbench" role="dialog" aria-modal="true" aria-label={`Expediente de ${provider.razonSocial}`} onMouseDown={(event) => event.stopPropagation()} style={{ width: 'min(1180px, 100%)', maxHeight: 'calc(100vh - 2rem)', margin: 0, overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box' }}>
      <div className="section-heading" style={{ position: 'sticky', top: '-1.5rem', zIndex: 2, margin: '-1.5rem -1.5rem 0', padding: '1.25rem 1.5rem 1rem', background: '#fff', borderBottom: '1px solid var(--color-border)' }}><div><p className="context-label">Expediente operativo</p><h3>{provider.razonSocial}</h3><p className="secondary-text">RUC {provider.ruc} · Paso {workflow?.provider.flujo?.paso ?? provider.flujo?.paso ?? '—'} · {substatusLabel(workflow?.provider.flujo?.subestado ?? provider.flujo?.subestado) || 'Sin estado'}</p></div><div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>{canEditData && !editingData ? <button className="btn-primary" type="button" onClick={() => { setEditingData(true); setMessage(''); }}>Editar datos del proveedor</button> : null}<button className="btn-secondary" type="button" onClick={onClose}>Cerrar</button></div></div>
      {editingData && workflow ? <ProviderDataEditor provider={workflow.provider} filterLabel={configuration.filters[0] || 'Filtro'} canEditIdentity={user?.role === 'administradora'} onCancel={() => setEditingData(false)} onSaved={(updated, changes) => { setEditingData(false); onChanged(updated); void load(); setMessage(changes ? `Datos del proveedor actualizados (${changes} cambio(s) registrados).` : 'No había cambios que guardar.'); }} /> : null}
      {message ? <p className={message.includes('No se pudo') ? 'form-error' : 'success-message'} role="status">{message}</p> : null}
      <div className="workbench-grid">
        <section><h4>Acciones disponibles</h4><div className="transition-list">{workflow?.transicionesDisponibles.length ? workflow.transicionesDisponibles.map((transition) => <button key={transition.codigo} type="button" className="btn-secondary" onClick={() => pickTransition(transition)}>{transition.etiqueta}</button>) : <p className="secondary-text">No tienes transiciones disponibles en este estado.</p>}</div>
          {selectedTransition ? <form className="transition-form" onSubmit={submitTransition}><h4>{selectedTransition.etiqueta}</h4>{selectedTransition.datosObligatorios.map(renderTransitionField)}{selectedTransition.codigo === 'EMITIR_ENTREGABLE' ? <fieldset className="module-score-fields"><legend>Evaluación por módulos</legend>{configuration.evaluationModules.map((module) => <label key={module}>{module}<input type="number" min="0" max="100" step="0.01" value={moduleScores[module] || ''} onChange={(event) => setModuleScores((current) => ({ ...current, [module]: event.target.value }))} /></label>)}</fieldset> : null}<button className="btn-primary" disabled={busy}>Guardar transición</button></form> : null}
        </section>
        <section><h4>Expediente</h4><div className="dossier-list"><p><strong>Pagos:</strong> {dossier?.payments.length || 0}</p><p><strong>Formularios:</strong> {dossier?.forms.length || 0}</p><p><strong>Visitas:</strong> {dossier?.inspections.length || 0}</p><p><strong>Certificados:</strong> {dossier?.certificates.length || 0}</p></div><p className="secondary-text">Los entregables se suben y consultan en «Status de proveedores» → «Entregables».</p>{dossier?.documents.map((document) => <a className="document-link" key={document.id} href={`/api/providers/${provider.id}/documents/${document.id}/content`} target="_blank" rel="noreferrer">{document.original_name} · {Math.ceil(document.byte_size / 1024)} KB</a>)}</section>
        <section><h4>WhatsApp preparado</h4><p className="secondary-text">No se envían mensajes hasta configurar Meta y habilitar el proveedor.</p><form className="transition-form" onSubmit={saveWhatsAppPreferences}><label>Teléfono WhatsApp<input name="phone" defaultValue={dossier?.contactPreferences?.whatsapp_phone || ''} placeholder="51999888777" /></label><label>Origen del consentimiento<input name="source" defaultValue={dossier?.contactPreferences?.whatsapp_opt_in_source || ''} placeholder="Formulario firmado" /></label><label className="checkbox-field"><input name="optIn" type="checkbox" defaultChecked={Boolean(dossier?.contactPreferences?.whatsapp_opt_in)} /> Consentimiento para WhatsApp</label><button className="btn-secondary" disabled={busy}>Guardar preferencia</button></form><p className="secondary-text">Eventos preparados: {dossier?.notifications.length || 0}; no se han enviado a Meta.</p></section>
      </div>
      {workflow?.cambiosDatos?.length ? <details className="history-panel"><summary>Ver correcciones de datos ({workflow.cambiosDatos.length})</summary><div className="timeline">{workflow.cambiosDatos.map((item) => <p key={item.id}><strong>{({ruc:'RUC',razonSocial:'Razón social',personaContacto:'Persona de contacto',telefonos:'Teléfonos',email:'Correo',direccion:'Dirección',departamento:'Departamento',distrito:'Distrito',actividadPrincipal:'Actividad principal',filtro_1:configuration.filters[0] || 'Filtro'} as Record<string, string>)[item.field] || item.field}</strong>: «{item.old_value || '—'}» → «{item.new_value || '—'}» · {item.changed_by_name || item.changed_by_role} · {new Date(item.created_at).toLocaleString('es-PE')}</p>)}</div></details> : null}
      <details className="history-panel"><summary>Ver trazabilidad ({workflow?.historial.length || 0} cambios)</summary><div className="timeline">{workflow?.historial.map((item) => <p key={item.id}><strong>{item.transition_code.split('_').join(' ')}</strong> · {item.to_substatus.split('_').join(' ')} · {new Date(item.created_at).toLocaleString('es-PE')}</p>)}</div></details>
    </section>
    </div>
  );
}

export default ProviderWorkbench;
