/** Descarga un Excel con la identidad de A&F (logo y colores), generado en el servidor. */
export interface StyledColumn { key: string; label: string; kind: 'text' | 'date' | 'number' | 'currency'; width: number }

export async function downloadStyledWorkbook(payload: { title: string; processId?: string; fileName: string; columns: StyledColumn[]; rows: Array<Record<string, unknown>> }) {
  const response = await fetch('/api/reports/workbook', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'No se pudo generar el archivo Excel.' }));
    throw new Error(body.error || 'No se pudo generar el archivo Excel.');
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `${payload.fileName}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
