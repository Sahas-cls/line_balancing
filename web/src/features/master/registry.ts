/** One page per master: built from a config by the page factory, or a custom page (skill matrix). Add it here and to ./nav.ts. */
import type { ComponentType } from 'react';
import { createMasterPage } from './page-factory';
import { factoriesConfig } from './configs/factories';
import { linesConfig } from './configs/lines';
import { operatorsConfig } from './configs/operators';
import { stylesConfig } from './configs/styles';
import { operationsConfig } from './configs/operations';
import { machineTypesConfig } from './configs/machine-types';
import { operationGradesConfig } from './configs/operation-grades';
import { skillOperationsConfig } from './configs/skill-operations';
import { SKILL_MATRIX_RESOURCE, SkillMatrixPage } from '@/features/skill-matrix/SkillMatrixPage';

export const MASTER_PAGES: { resource: string; title: string; Component: ComponentType }[] = [
  { resource: factoriesConfig.resource, title: factoriesConfig.title, Component: createMasterPage(factoriesConfig) },
  { resource: linesConfig.resource, title: linesConfig.title, Component: createMasterPage(linesConfig) },
  { resource: operatorsConfig.resource, title: operatorsConfig.title, Component: createMasterPage(operatorsConfig) },
  { resource: stylesConfig.resource, title: stylesConfig.title, Component: createMasterPage(stylesConfig) },
  { resource: operationsConfig.resource, title: operationsConfig.title, Component: createMasterPage(operationsConfig) },
  { resource: machineTypesConfig.resource, title: machineTypesConfig.title, Component: createMasterPage(machineTypesConfig) },
  { resource: operationGradesConfig.resource, title: operationGradesConfig.title, Component: createMasterPage(operationGradesConfig) },
  { resource: skillOperationsConfig.resource, title: skillOperationsConfig.title, Component: createMasterPage(skillOperationsConfig) },
  { resource: SKILL_MATRIX_RESOURCE, title: 'Skill matrix', Component: SkillMatrixPage },
];
