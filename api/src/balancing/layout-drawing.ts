/**
 * The centre lane of the workbook's Layout sheet, drawn as real Excel shapes as in "New Layout Format.xlsx":
 * a machine for each station (table, seat and arc, turned to face its operator, labelled with the machine type),
 * a TABLE between each pair, the conveyor rails on both sides of the lane, and blue arrows for the flow up the line.
 *
 * exceljs can't create shapes, so the workbook is written first and the shapes are then added to the Layout
 * sheet's drawing part (the one exceljs made for the logo) with JSZip.
 */
import JSZip from 'jszip';

const EMU_PX = 9525;
const EMU_PT = 12700;

/** Sheet geometry: absolute positions in EMU from column widths (characters) and row heights (points). */
export class Grid {
  private xs: number[] = [0];
  private ys: number[] = [0];

  constructor(colWidths: number[], rowHeights: number[]) {
    // Excel's column width in pixels for the default 11 pt Calibri (maximum digit width 7 px).
    for (const w of colWidths) this.xs.push(this.xs.at(-1)! + Math.trunc(((256 * w + Math.trunc(128 / 7)) / 256) * 7) * EMU_PX);
    for (const h of rowHeights) this.ys.push(this.ys.at(-1)! + Math.round(h * EMU_PT));
  }

  /** Left edge of column c (1-based). */
  x(c: number) {
    return this.xs[c - 1]!;
  }

  /** Top edge of row r (1-based). */
  y(r: number) {
    return this.ys[r - 1]!;
  }

  private cell(edges: number[], v: number): [number, number] {
    let i = 0;
    while (i < edges.length - 2 && edges[i + 1]! <= v) i++;
    return [i, Math.round(v - edges[i]!)];
  }

  anchor(x1: number, y1: number, x2: number, y2: number) {
    const [c1, co1] = this.cell(this.xs, x1);
    const [r1, ro1] = this.cell(this.ys, y1);
    const [c2, co2] = this.cell(this.xs, x2);
    const [r2, ro2] = this.cell(this.ys, y2);
    return (
      `<xdr:from><xdr:col>${c1}</xdr:col><xdr:colOff>${co1}</xdr:colOff><xdr:row>${r1}</xdr:row><xdr:rowOff>${ro1}</xdr:rowOff></xdr:from>` +
      `<xdr:to><xdr:col>${c2}</xdr:col><xdr:colOff>${co2}</xdr:colOff><xdr:row>${r2}</xdr:row><xdr:rowOff>${ro2}</xdr:rowOff></xdr:to>`
    );
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const R = Math.round;

const OUTLINE = '<a:ln w="25400" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="4F81BD"><a:shade val="15000"/></a:srgbClr></a:solidFill><a:prstDash val="solid"/></a:ln>';
const WHITE = '<a:solidFill><a:sysClr val="window" lastClr="FFFFFF"/></a:solidFill>';
const run = (text: string, sz: number, font: string, bold = true) =>
  `<a:r><a:rPr lang="en-US" sz="${sz}" b="${bold ? 1 : 0}"><a:solidFill><a:sysClr val="windowText" lastClr="000000"/></a:solidFill>` +
  `<a:latin typeface="${font}"/><a:cs typeface="${font}"/></a:rPr><a:t>${esc(text)}</a:t></a:r>`;

/** Shapes for one Layout sheet; ids are unique within the drawing (exceljs uses the low ones for pictures). */
export class LaneDrawing {
  private out: string[] = [];
  private id = 1000;

  constructor(private g: Grid) {}

  get xml() {
    return this.out.join('');
  }

  /**
   * A sewing machine as in the workbook: a table with the machine label, an arc and a round seat. Unturned, the
   * table is on top and the seat below; it is turned 90° so the seat faces the operator's box on that side.
   * (cx, cy) is the centre; `len` runs along the line, `depth` across it.
   */
  machine(cx: number, cy: number, faceLeft: boolean, label: string, len = 1087927, depth = 844780) {
    const id = this.id;
    this.id += 4;
    // The group's own frame is the unturned box (len wide, depth high), centred on (cx, cy).
    const off = `<a:off x="${R(cx - len / 2)}" y="${R(cy - depth / 2)}"/><a:ext cx="${len}" cy="${depth}"/>`;
    // Children use the workbook's coordinates for this group, so the proportions are the workbook's.
    const ch = '<a:chOff x="639533" y="1809018"/><a:chExt cx="688522" cy="686532"/>';
    const sz = label.length <= 5 ? 1200 : label.length <= 9 ? 1000 : 800;
    const part = (n: number, name: string, prst: string, xfrm: string, body: string) =>
      `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${id + n}" name="${name} ${id + n}"/><xdr:cNvSpPr/></xdr:nvSpPr>` +
      `<xdr:spPr>${xfrm}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${WHITE}${OUTLINE}</xdr:spPr>` +
      `<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${body}</a:p></xdr:txBody></xdr:sp>`;
    this.out.push(
      `<xdr:twoCellAnchor>${this.g.anchor(cx - depth / 2, cy - len / 2, cx + depth / 2, cy + len / 2)}` +
        `<xdr:grpSp><xdr:nvGrpSpPr><xdr:cNvPr id="${id}" name="Machine ${id}"/><xdr:cNvGrpSpPr/></xdr:nvGrpSpPr>` +
        `<xdr:grpSpPr><a:xfrm rot="${faceLeft ? 5400000 : 16200000}">${off}${ch}</a:xfrm></xdr:grpSpPr>` +
        part(1, 'Table', 'rect', '<a:xfrm><a:off x="639533" y="1809018"/><a:ext cx="688522" cy="325140"/></a:xfrm>', run(label, sz, 'Calibri')) +
        part(2, 'Arc', 'blockArc', '<a:xfrm rot="10800000"><a:off x="649098" y="1818580"/><a:ext cx="669395" cy="669403"/></a:xfrm>', '') +
        part(3, 'Seat', 'flowChartConnector', '<a:xfrm rot="10800000"><a:off x="821228" y="2191533"/><a:ext cx="318090" cy="304017"/></a:xfrm>', '') +
        `</xdr:grpSp><xdr:clientData/></xdr:twoCellAnchor>`,
    );
  }

  /** A box with centred text: the TABLE between pairs, the input and end-line check tables. */
  box(x1: number, y1: number, x2: number, y2: number, text: string, sz = 1100) {
    const id = this.id++;
    this.out.push(
      `<xdr:twoCellAnchor>${this.g.anchor(x1, y1, x2, y2)}<xdr:sp macro="" textlink="">` +
        `<xdr:nvSpPr><xdr:cNvPr id="${id}" name="Table ${id}"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr>` +
        `<xdr:spPr><a:xfrm><a:off x="${R(x1)}" y="${R(y1)}"/><a:ext cx="${R(x2 - x1)}" cy="${R(y2 - y1)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${WHITE}` +
        `<a:ln w="28575" cmpd="sng"><a:solidFill><a:sysClr val="windowText" lastClr="000000"/></a:solidFill></a:ln></xdr:spPr>` +
        `<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"/><a:lstStyle/>` +
        `<a:p><a:pPr algn="ctr"/>${run(text, sz, 'Times New Roman')}</a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`,
    );
  }

  /** A conveyor rail: a narrow strip with rungs. */
  rail(x1: number, y1: number, x2: number, y2: number) {
    const id = this.id++;
    this.out.push(
      `<xdr:twoCellAnchor>${this.g.anchor(x1, y1, x2, y2)}<xdr:sp macro="" textlink="">` +
        `<xdr:nvSpPr><xdr:cNvPr id="${id}" name="Rail ${id}"/><xdr:cNvSpPr/></xdr:nvSpPr>` +
        `<xdr:spPr><a:xfrm><a:off x="${R(x1)}" y="${R(y1)}"/><a:ext cx="${R(x2 - x1)}" cy="${R(y2 - y1)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
        `<a:pattFill prst="narHorz"><a:fgClr><a:srgbClr val="404040"/></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"/></a:bgClr></a:pattFill>` +
        `<a:ln w="15875"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></xdr:spPr>` +
        `<xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`,
    );
  }

  /** The blue flow arrow, pointing up from y1 (bottom) to y2 (top). */
  arrowUp(x: number, y1: number, y2: number) {
    const id = this.id++;
    this.out.push(
      `<xdr:twoCellAnchor>${this.g.anchor(x, y2, x + 1, y1)}<xdr:cxnSp macro="">` +
        `<xdr:nvCxnSpPr><xdr:cNvPr id="${id}" name="Flow ${id}"/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr>` +
        `<xdr:spPr><a:xfrm flipV="1"><a:off x="${R(x)}" y="${R(y2)}"/><a:ext cx="0" cy="${R(y1 - y2)}"/></a:xfrm>` +
        `<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:noFill/>` +
        `<a:ln w="57150" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="4F81BD"/></a:solidFill><a:prstDash val="solid"/><a:tailEnd type="triangle"/></a:ln>` +
        `</xdr:spPr></xdr:cxnSp><xdr:clientData/></xdr:twoCellAnchor>`,
    );
  }
}

/** Adds the shapes to the drawing of the named sheet in a written workbook. */
export async function addSheetShapes(xlsx: Buffer, sheetName: string, shapesXml: string): Promise<Buffer> {
  if (!shapesXml) return xlsx;
  const zip = await JSZip.loadAsync(xlsx);
  const read = async (p: string) => {
    const f = zip.file(p);
    if (!f) throw new Error(`Workbook part missing: ${p}`);
    return f.async('string');
  };
  const relTarget = (rels: string, id: string) => new RegExp(`<Relationship[^>]*Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${id}"`).exec(rels)?.[1];

  const wbXml = await read('xl/workbook.xml');
  const rid = new RegExp(`<sheet [^>]*name="${sheetName}"[^>]*r:id="([^"]+)"`).exec(wbXml)?.[1];
  if (!rid) throw new Error(`Sheet not found: ${sheetName}`);
  const sheetPath = 'xl/' + relTarget(await read('xl/_rels/workbook.xml.rels'), rid)!.replace(/^\/?xl\//, '');
  const sheetRels = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const drawingTarget = /Target="([^"]*drawings\/drawing\d+\.xml)"/.exec(await read(sheetRels))?.[1];
  if (!drawingTarget) throw new Error(`No drawing on sheet ${sheetName}`);
  const drawingPath = 'xl/drawings/' + drawingTarget.split('/').at(-1);
  const drawing = await read(drawingPath);
  zip.file(drawingPath, drawing.replace('</xdr:wsDr>', `${shapesXml}</xdr:wsDr>`));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
