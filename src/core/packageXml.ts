import { ChangedComponent } from './deltaScanner.js';

/**
 * Render a Metadata API `package.xml` from a flat list of changed components,
 * grouped by type with sorted, de-duplicated members.
 */
export function buildPackageXml(components: ChangedComponent[], apiVersion: string): string {
  const byType = new Map<string, Set<string>>();
  for (const c of components) {
    let members = byType.get(c.type);
    if (!members) {
      members = new Set<string>();
      byType.set(c.type, members);
    }
    members.add(c.member);
  }

  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<Package xmlns="http://soap.sforce.com/2006/04/metadata">');

  for (const type of [...byType.keys()].sort((a, b) => a.localeCompare(b))) {
    const members = [...byType.get(type)!].sort((a, b) => a.localeCompare(b));
    lines.push('    <types>');
    for (const member of members) {
      lines.push(`        <members>${escapeXml(member)}</members>`);
    }
    lines.push(`        <name>${escapeXml(type)}</name>`);
    lines.push('    </types>');
  }

  lines.push(`    <version>${escapeXml(stripV(apiVersion))}</version>`);
  lines.push('</Package>');
  lines.push('');
  return lines.join('\n');
}

function stripV(apiVersion: string): string {
  return apiVersion.replace(/^v/i, '');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
