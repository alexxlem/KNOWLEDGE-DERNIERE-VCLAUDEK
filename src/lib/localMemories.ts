import type { UniverseEdge, UniverseNode } from '../types/universe.ts';

export type LocalMemoryType = 'fact' | 'note' | 'project';

export interface LocalMemoryEntry {
  id: string;
  type: LocalMemoryType;
  text: string;
  title: string;
  domainId: string;
  domainLabel: string;
  createdAt: string;
  linkedNodeId?: string | null;
}

const LOCAL_MEMORIES_KEY = 'ku:local-memories:v1';

export function isLocalMemoryId(id: string): boolean {
  return id.startsWith('local-mem-');
}

export function loadLocalMemories(): LocalMemoryEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_MEMORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalMemoryEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        (item.type === 'fact' || item.type === 'note' || item.type === 'project') &&
        typeof item.text === 'string' &&
        typeof item.title === 'string' &&
        typeof item.createdAt === 'string'
    );
  } catch {
    return [];
  }
}

export function saveLocalMemories(entries: LocalMemoryEntry[]): void {
  try {
    localStorage.setItem(LOCAL_MEMORIES_KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    // Ignore storage quota errors
  }
}

export function createLocalMemoryEntry(input: {
  type: LocalMemoryType;
  text: string;
  domainId: string;
  domainLabel: string;
  linkedNodeId?: string | null;
}): LocalMemoryEntry {
  const clean = input.text.trim();
  const title = clean.length > 48 ? `${clean.slice(0, 45).trim()}…` : clean;
  return {
    id: `local-mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: input.type,
    text: clean,
    title: title || (input.type === 'project' ? 'Nouveau projet' : input.type === 'fact' ? 'Nouveau fait' : 'Nouvelle note'),
    domainId: input.domainId,
    domainLabel: input.domainLabel,
    createdAt: new Date().toISOString(),
    linkedNodeId: input.linkedNodeId ?? null,
  };
}

export function localMemoriesToNodesAndEdges(
  entries: LocalMemoryEntry[],
  existingNodes: UniverseNode[]
): { nodes: UniverseNode[]; edges: UniverseEdge[] } {
  const existingIds = new Set(existingNodes.map((n) => n.id));
  const nodes: UniverseNode[] = [];
  const edges: UniverseEdge[] = [];

  for (const e of entries) {
    const typeTag = e.type === 'project' ? 'project' : e.type === 'fact' ? 'memory' : 'note';
    nodes.push({
      id: e.id,
      kind: e.type === 'project' ? 'database' : 'page',
      title: e.title,
      icon: e.type === 'project' ? '◆' : e.type === 'fact' ? '✦' : '•',
      url: '',
      parentType: 'workspace',
      parentId: null,
      databaseId: null,
      databaseTitle: e.type === 'project' ? 'Projet local' : e.type === 'fact' ? 'Mémoire' : 'Note',
      createdTime: e.createdAt,
      lastEditedTime: e.createdAt,
      archived: false,
      tags: [typeTag, 'local'],
      explicitDomainValue: e.domainLabel,
      properties: {
        Contenu: {
          name: 'Contenu',
          type: 'rich_text',
          value: e.text,
          editable: false,
        },
        Type: {
          name: 'Type',
          type: 'select',
          value: e.type === 'project' ? 'Project' : e.type === 'fact' ? 'Fact' : 'Note',
          editable: false,
        },
      },
      relationPropertyTargets: e.linkedNodeId ? [{ propertyName: 'Lié à', targetIds: [e.linkedNodeId] }] : [],
    });

    if (e.linkedNodeId && (existingIds.has(e.linkedNodeId) || entries.some((o) => o.id === e.linkedNodeId))) {
      edges.push({
        id: `local-edge-${e.id}-${e.linkedNodeId}`,
        source: e.id,
        target: e.linkedNodeId,
        origin: 'explicit_relation',
        category: 'explicit',
        label: 'Mémoire liée',
        weight: 1,
      });
    }
  }

  return { nodes, edges };
}

/**
 * Classifies any UniverseNode into one of the requested quick-search buckets:
 * 'project' | 'memory' | 'note'
 */
export function classifyNodeBucket(node: UniverseNode): 'project' | 'memory' | 'note' {
  const tagsLower = node.tags.map((t) => t.toLowerCase());
  const dbLower = (node.databaseTitle || '').toLowerCase();
  const titleLower = node.title.toLowerCase();
  if (
    node.kind === 'database' ||
    tagsLower.some((t) => t.includes('project') || t.includes('projet')) ||
    dbLower.includes('projet') ||
    dbLower.includes('project') ||
    titleLower.includes('projet')
  ) {
    return 'project';
  }
  if (
    tagsLower.some((t) => t.includes('memory') || t.includes('fact') || t.includes('mémoire') || t.includes('memoire')) ||
    dbLower.includes('mémoire') ||
    dbLower.includes('memory')
  ) {
    return 'memory';
  }
  return 'note';
}
