/**
 * Structured action submission rules for the main bloc action system.
 *
 * This module is deliberately independent of the UI and database so the same
 * validation can be reused by player submission, GM tools, and turn processing.
 */

export const ACTION_MAX_LENGTH = 1000;
export const ACTION_TOTAL_MAX_LENGTH = 1000;
export const PRIORITY_POINTS_PER_TURN = 100;
export const PRIORITY_POINTS_BY_BLOC: Record<string, number> = {
  'Pax Americana': 100,
  'Sino-Russian Axis': 105,
  'European Union': 110,
  'Monsoon Pact': 120,
  'Meridian Axis': 130,
};
export function getPriorityPointsForBloc(blocName: string): number {
  return PRIORITY_POINTS_BY_BLOC[blocName] ?? PRIORITY_POINTS_PER_TURN;
}

export const ACTION_SLOTS = [
  { id: 'military-1', category: 'military' },
  { id: 'military-2', category: 'military' },
  { id: 'economic-1', category: 'economic' },
  { id: 'economic-2', category: 'economic' },
  { id: 'diplomatic-1', category: 'diplomatic' },
  { id: 'diplomatic-2', category: 'diplomatic' },
  { id: 'wildcard-1', category: 'wildcard' },
] as const;

export type ActionSlotId =
  | (typeof ACTION_SLOTS)[number]['id']
  | 'bonus-eu-diplomatic'
  | 'bonus-switzerland-economic'
  | 'bonus-israel-diplomatic'
  | 'bonus-iraq-military'
  | 'bonus-usa-economic'
  | 'bonus-germany-military'
  | 'military-3'
  | 'technology-1';
export type ActionCategory = 'military' | 'economic' | 'diplomatic' | 'technology' | 'wildcard';

export interface ActionSlotDefinition {
  id: string;
  category: ActionCategory;
  label: string;
}

export function getActionSlotsForBloc(
  blocName: string,
  controlledTerritories: string[] = [],
  scenarioId: string = 'main',
): ActionSlotDefinition[] {
  if (scenarioId === 'wwii-1941') {
    const slots: ActionSlotDefinition[] = [
      { id: 'military-1', category: 'military', label: 'Military 1' },
      { id: 'military-2', category: 'military', label: 'Military 2' },
      { id: 'military-3', category: 'military', label: 'Military 3' },
      { id: 'economic-1', category: 'economic', label: 'Economic 1' },
      { id: 'economic-2', category: 'economic', label: 'Economic 2' },
      { id: 'diplomatic-1', category: 'diplomatic', label: 'Diplomatic / Aid' },
      { id: 'technology-1', category: 'technology', label: 'Technology / Research' },
    ];
    if (blocName === 'USA') slots.push({ id: 'bonus-usa-economic', category: 'economic', label: 'American Industrial Capacity — Economic' });
    if (blocName === 'Germany') slots.push({ id: 'bonus-germany-military', category: 'military', label: 'Blitzkrieg — Military' });
    return slots;
  }
  const slots: ActionSlotDefinition[] = ACTION_SLOTS.map((slot) => ({
    ...slot,
    label: slot.category === 'wildcard'
      ? 'Wildcard'
      : slot.category[0].toUpperCase() + slot.category.slice(1) + ' ' + (slot.id.endsWith('-1') ? '1' : '2'),
  }));

  if (blocName === 'European Union') {
    slots.push({ id: 'bonus-eu-diplomatic', category: 'diplomatic', label: 'EU Soft Power — Diplomatic' });
  }
  if (controlledTerritories.includes('Switzerland')) {
    slots.push({ id: 'bonus-switzerland-economic', category: 'economic', label: 'Swiss Bank — Economic' });
  }
  if (controlledTerritories.includes('Israel')) {
    slots.push({ id: 'bonus-israel-diplomatic', category: 'diplomatic', label: 'Global Influence — Diplomatic' });
  }
  if (controlledTerritories.includes('Iraq')) {
    slots.push({ id: 'bonus-iraq-military', category: 'military', label: 'Fertile Crescent — Military' });
  }
  return slots;
}

export interface ActionSlotSubmission {
  slotId: string;
  text: string;
  priority: number;
}

export interface StructuredActionSubmission {
  slots: ActionSlotSubmission[];
}

export interface ActionValidationResult {
  valid: boolean;
  error?: string;
  submission?: StructuredActionSubmission;
}

const slotById = (definitions: ActionSlotDefinition[]) =>
  new Map<string, ActionSlotDefinition>(definitions.map((slot) => [slot.id, slot]));

/**
 * Validate an untrusted request body. Slot categories are assigned by the
 * server from slotId; clients cannot turn a military slot into another type.
 */
export function validateActionSubmission(
  input: unknown,
  definitions: ActionSlotDefinition[] = getActionSlotsForBloc(''),
  blocName = '',
): ActionValidationResult {
  const definitionById = slotById(definitions);
  if (!input || typeof input !== 'object' || !('slots' in input)) {
    return { valid: false, error: 'A structured action submission is required.' };
  }

  const rawSlots = (input as { slots?: unknown }).slots;
  if (!Array.isArray(rawSlots) || rawSlots.length !== definitions.length) {
    return {
      valid: false,
      error: 'You must submit all available action slots. Leave unused slots blank with 0 priority.',
    };
  }

  const priorityBudget = getPriorityPointsForBloc(blocName);
  const seen = new Set<string>();
  const slots: ActionSlotSubmission[] = [];
  let totalPriority = 0;
  let totalCharacters = 0;

  for (const raw of rawSlots) {
    if (!raw || typeof raw !== 'object') {
      return { valid: false, error: 'Each action slot must be a valid object.' };
    }

    const candidate = raw as { slotId?: unknown; text?: unknown; priority?: unknown };
    if (typeof candidate.slotId !== 'string' || !definitionById.has(candidate.slotId)) {
      return { valid: false, error: 'An action slot has an unknown slot ID.' };
    }
    if (seen.has(candidate.slotId)) {
      return { valid: false, error: 'Each action slot can only be submitted once.' };
    }
    seen.add(candidate.slotId);

    if (typeof candidate.text !== 'string') {
      return { valid: false, error: 'Action text must be a string.' };
    }
    const text = candidate.text.trim();
    if (text.length > ACTION_MAX_LENGTH) {
      return { valid: false, error: `Each action is limited to ${ACTION_MAX_LENGTH} characters.` };
    }

    if (
      typeof candidate.priority !== 'number' ||
      !Number.isInteger(candidate.priority) ||
      (candidate.priority !== 0 && (candidate.priority < 10 || candidate.priority > priorityBudget))
    ) {
      return { valid: false, error: `Priority must be 0 or a whole number from 10 to ${priorityBudget}.` };
    }

    if (candidate.priority === 0 && text.length > 0) {
      return { valid: false, error: 'Clear the action text when setting its priority to 0.' };
    }
    if (candidate.priority > 0 && text.length === 0) {
      return { valid: false, error: 'Enter an action or set its priority to 0 to skip that slot.' };
    }

    totalPriority += candidate.priority;
    totalCharacters += text.length;
    slots.push({
      slotId: candidate.slotId as ActionSlotId,
      text,
      priority: candidate.priority,
    });
  }

  if (seen.size !== definitions.length) {
    return { valid: false, error: 'One or more required action slots are missing.' };
  }
  if (totalCharacters > ACTION_TOTAL_MAX_LENGTH) {
    return {
      valid: false,
      error: `Your entire submission is limited to ${ACTION_TOTAL_MAX_LENGTH} characters across all action slots (currently ${totalCharacters}).`,
    };
  }
  if (totalPriority > priorityBudget) {
    return {
      valid: false,
      error: `Your bloc has ${priorityBudget} Priority Points this turn; your assignments currently use ${totalPriority}.`,
    };
  }

  // Return a canonical order regardless of the order supplied by the client.
  const canonicalSlots = definitions.map(
    (definition) => slots.find((slot) => slot.slotId === definition.id)!,
  );

  return {
    valid: true,
    submission: { slots: canonicalSlots },
  };
}

/** Human-readable form retained for the existing Perfect Knowledge pipeline. */
export function formatStructuredActions(
  submission: StructuredActionSubmission,
  definitions: ActionSlotDefinition[] = getActionSlotsForBloc(''),
  blocName = '',
): string {
  const definitionById = slotById(definitions);
  const priorityBudget = getPriorityPointsForBloc(blocName);
  const active = submission.slots.filter((slot) => slot.priority > 0);
  const priorities = [...new Set(active.map((slot) => slot.priority))].sort((a, b) => b - a);

  return priorities.map((priority) => {
    const tied = active.filter((slot) => slot.priority === priority);
    const heading = tied.length > 1
      ? `[PRIORITY ${priority}/${priorityBudget} — TIED GROUP; AI MUST CHOOSE CONTEXTUAL ORDER]`
      : `[PRIORITY ${priority}/${priorityBudget}]`;

    const lines = tied.map((slot) => {
      const category = definitionById.get(slot.slotId)!.category.toUpperCase();
      return `[ ${category} ] ${slot.text}`;
    });

    return [heading, ...lines].join('\n');
  }).join('\n\n');
}
