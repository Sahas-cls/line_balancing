/**
 * Reference master data from the UX prototype (LineIQ_Prototype_v3). Idempotent: upserts by business code.
 * Operations and SMVs are the OBD of style 10356563 (New Layout Format.xlsx).
 * Operators are NOT seeded: the prototype's operator names are fictitious. Add real ones in Master setup.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const FACTORIES = [
  { code: 'AVS', name: 'Avissawella plant', location: 'Avissawella' },
  { code: 'KTN', name: 'Katunayake plant', location: 'Katunayake EPZ' },
];

const STYLES = [
  { code: '10356563', product: "Ladies' T-shirt", buyer: 'VS' },
  { code: '1617', product: 'Pant', buyer: null },
  { code: '10288420', product: 'Polo T-shirt', buyer: 'Internal' },
];

const LINES = [
  { code: 'L12', name: 'Line 12', factory: 'AVS', style: '10356563' },
  { code: 'L04', name: 'Line 04', factory: 'AVS', style: '1617' },
  { code: 'L03', name: 'Line 03', factory: 'AVS', style: '10288420' },
];

const MACHINES = [
  { code: '4OL', name: '4-thread overlock', stitchClass: '514', isManual: false },
  { code: 'SNLS', name: 'Single-needle lockstitch', stitchClass: '301', isManual: false },
  { code: 'FB', name: 'Flat bed, 1-needle', stitchClass: '406', isManual: false },
  { code: 'CYL', name: 'Cylinder bed, 2-needle', stitchClass: '406', isManual: false },
  { code: 'LSC', name: '2-needle flatlock, left cutter', stitchClass: '406', isManual: false },
  { code: 'HEL', name: 'Helper table', stitchClass: null, isManual: true },
  { code: 'IRON', name: 'Press table', stitchClass: null, isManual: true },
  { code: 'QC', name: 'Check table', stitchClass: null, isManual: true },
];

// OBD · style 10356563. [opNo, name, section, machine, smv, requiredGrade, seq, workAid]
const OPERATIONS: [string, string, string, string, number, string, number, string | null][] = [
  ['1', 'Neck rib join with tack', 'Neck', 'SNLS', 0.2695, 'D', 1, null],
  ['8', 'Shoulder join ×2', 'Body', '4OL', 0.3899, 'B', 2, null],
  ['2', 'Neck rib attach', 'Neck', '4OL', 0.5183, 'A', 3, null],
  ['4', 'Neck piping attach', 'Neck', 'FB', 0.2772, 'B', 4, null],
  ['5', 'Neck piping close with label', 'Neck', 'SNLS', 0.3, 'A', 5, null],
  ['H2', 'Neck edge piping cut', 'Neck', 'HEL', 0.48, 'C', 6, 'Helper table'],
  ['6', 'Neck front close', 'Neck', 'CYL', 0.3, 'B', 7, null],
  ['9', 'Sleeve attach ×2', 'Assembly', '4OL', 0.7304, 'C', 8, null],
  ['10', 'Side seam join ×2', 'Assembly', '4OL', 0.6282, 'A', 9, null],
  ['11', 'Sleeve hem close ×2', 'Hemming', 'LSC', 0.7009, 'A', 10, 'Folder'],
  ['12', 'Bottom hem close', 'Hemming', 'LSC', 0.6699, 'A', 11, 'Folder'],
];

async function main() {
  const factoryId: Record<string, number> = {};
  for (const f of FACTORIES) {
    factoryId[f.code] = (await prisma.factory.upsert({ where: { code: f.code }, update: {}, create: f })).id;
  }

  const styleId: Record<string, number> = {};
  for (const s of STYLES) {
    styleId[s.code] = (await prisma.style.upsert({ where: { code: s.code }, update: {}, create: s })).id;
  }

  for (const l of LINES) {
    await prisma.line.upsert({
      where: { code: l.code },
      update: {},
      create: { code: l.code, name: l.name, factoryId: factoryId[l.factory]!, currentStyleId: styleId[l.style]! },
    });
  }

  const machineId: Record<string, number> = {};
  for (const m of MACHINES) {
    machineId[m.code] = (await prisma.machineType.upsert({ where: { code: m.code }, update: {}, create: m })).id;
  }

  const style = styleId['10356563']!;
  for (const [opNo, name, section, machine, smv, requiredGrade, seq, workAid] of OPERATIONS) {
    await prisma.operation.upsert({
      where: { styleId_opNo: { styleId: style, opNo } },
      update: {},
      create: { styleId: style, opNo, name, section, machineTypeId: machineId[machine]!, smv, requiredGrade, seq, workAid },
    });
  }

  console.log(
    `Seeded ${FACTORIES.length} factories, ${STYLES.length} styles, ${LINES.length} lines, ` +
      `${MACHINES.length} machine types, ${OPERATIONS.length} operations.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
