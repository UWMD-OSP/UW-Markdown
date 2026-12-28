import type { UWDocumentEnvelope, UWEnvelopeBlock } from './envelope.js';
import { hasBlockShape } from './block-kind.js';
const writeCSV = (rows: string[][]) => `${rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')}\r\n`;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isEnvelopeBlock = (value: unknown): value is UWEnvelopeBlock => hasBlockShape(value);
export function buildViews(envelope: UWDocumentEnvelope): Array<{ path: string; profile: string; sourceSections: string[]; csv: string }> {
  const views: Array<{ path: string; profile: string; sourceSections: string[]; csv: string }> = [];
  views.push({ path: 'views/deal_summary.csv', profile: 'deal_summary', sourceSections: ['frontmatter'], csv: encodeWideRows([flattenViewObject(envelope.frontmatter, '', {}, new Map(), 'frontmatter')]) });
  for (const [profile, section, preferredArray] of [
    ['rent_roll', 'rent_roll', 'units'],
    ['operating_statement', 'noi_model', null],
    ['debt', 'debt_structure', null],
    ['valuation', 'valuation', null],
    ['sources_uses', 'sources_uses', null],
  ] as const) {
    const block = currentSectionBlock(envelope, section);
    if (!block) continue;
    const content = Object.fromEntries(Object.entries(block.content).filter(([key]) => key !== '_meta'));
    let rows: Record<string, unknown>[];
    const list = preferredArray ? content[preferredArray] : null;
    if (Array.isArray(list) && list.length > 0) {
      rows = list.map((item, rowIndex) => ({ row_index: rowIndex, ...flattenViewObject(item, '', {}, new Map(), `${section}/units/${rowIndex}`) }));
    } else {
      rows = [flattenViewObject(content, '', {}, new Map(), section)];
    }
    views.push({ path: `views/${profile}.csv`, profile, sourceSections: [section], csv: encodeWideRows(rows) });
  }
  return views;
}

function encodeWideRows(rows: Record<string, unknown>[]): string {
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))].sort();
  return writeCSV([
    headers,
    ...rows.map((row) => headers.map((header) => safeViewCell(displayCell(row[header])))),
  ]);
}

function flattenViewObject(value: unknown, prefix = '', output: Record<string, unknown> = {}, origins = new Map<string, string>(), pointer = ''): Record<string, unknown> {
  if (isRecord(value)) {
    for (const key of Object.keys(value).sort()) {
      const path = prefix ? `${prefix}.${key}` : key;
      const child = value[key];
      const source = `${pointer}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
      if (isRecord(child)) flattenViewObject(child, path, output, origins, source);
      else {
        if (Object.hasOwn(output, path)) {
          console.warn(`Warning: CSV view omits stated value ${origins.get(path)} = ${displayCell(output[path])}; column ${JSON.stringify(path)} is replaced by ${source}. Both values remain in canonical tables.`);
        }
        Object.defineProperty(output,path,{value:child,enumerable:true,writable:true,configurable:true});
        origins.set(path, source);
      }
    }
  } else if (prefix) Object.defineProperty(output,prefix,{value,enumerable:true,writable:true,configurable:true});
  return output;
}

function safeViewCell(value: string): string {
  return /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function displayCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function currentSectionBlock(envelope: UWDocumentEnvelope, section: string): UWEnvelopeBlock | null {
  const entry = envelope.sections[section];
  if (isEnvelopeBlock(entry)) return entry;
  if (isRecord(entry)) return Object.values(entry).find(isEnvelopeBlock) ?? null;
  return null;
}

