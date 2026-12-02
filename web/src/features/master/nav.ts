import { Award, Cpu, Factory, Grid3x3, Layers, ListChecks, Shirt, Users, Wrench, type LucideIcon } from 'lucide-react';

export interface MasterNavItem {
  resource: string;
  title: string;
  icon: LucideIcon;
}

/** Order of the sidebar entries and the tabs on every master page. */
export const MASTER_NAV: MasterNavItem[] = [
  { resource: 'factories', title: 'Factories', icon: Factory },
  { resource: 'lines', title: 'Lines', icon: Layers },
  { resource: 'operators', title: 'Operators', icon: Users },
  { resource: 'styles', title: 'Styles', icon: Shirt },
  { resource: 'operations', title: 'Operations', icon: Wrench },
  { resource: 'machine-types', title: 'Machines', icon: Cpu },
  { resource: 'operation-grades', title: 'Operation grades', icon: Award },
  { resource: 'skill-operations', title: 'Skill operations', icon: ListChecks },
  { resource: 'skill-matrix', title: 'Skill matrix', icon: Grid3x3 },
];

export const masterPath = (resource: string) => `/master/${resource}`;
