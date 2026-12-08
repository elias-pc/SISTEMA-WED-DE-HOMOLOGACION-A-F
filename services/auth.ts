import type { UserRole } from '../types';

export const roleLabels: Record<UserRole, string> = { cliente: 'Cliente', ejecutiva: 'Ejecutiva', administradora: 'Administrador', jefe_inspecciones: 'Jefe de inspectores', inspector: 'Inspector' };

export const routeRoles: Record<string, UserRole[]> = {
  // El Jefe de inspectores trabaja solo con su bandeja de asignación y la trazabilidad de inspectores.
  '/': ['cliente', 'ejecutiva', 'administradora', 'inspector'],
  '/proveedores': ['cliente', 'ejecutiva', 'administradora', 'inspector'],
  '/mi-cartera': ['ejecutiva'],
  '/inspectores': ['jefe_inspecciones'],
  '/homologaciones': ['cliente', 'ejecutiva', 'administradora', 'inspector'],
  '/reportes': ['ejecutiva', 'administradora', 'jefe_inspecciones', 'inspector'],
  '/configuracion': ['administradora'],
  '/carteras': ['administradora'],
  '/usuarios': ['administradora'],
  '/profile': ['cliente', 'ejecutiva', 'administradora', 'jefe_inspecciones', 'inspector'],
};
