/**
 * Rule-based emergency triage. It decides how urgently the request is shown to hospitals and
 * which bed types to look for first. It is a dispatch aid, not a diagnosis.
 */

const CONDITIONS = {
  chest_pain: { label: 'Chest pain / heart attack', priority: 1, beds: ['icu', 'emergency', 'ventilator', 'oxygen', 'general'] },
  stroke: { label: 'Stroke (face drooping, weakness, slurred speech)', priority: 1, beds: ['icu', 'emergency', 'general'] },
  breathing: { label: 'Severe breathing difficulty', priority: 1, beds: ['oxygen', 'icu', 'ventilator', 'emergency', 'general'] },
  unconscious: { label: 'Unconscious / not responding', priority: 1, beds: ['icu', 'emergency', 'ventilator', 'general'] },
  accident: { label: 'Accident / serious injury', priority: 2, beds: ['emergency', 'icu', 'general'] },
  bleeding: { label: 'Heavy bleeding', priority: 2, beds: ['emergency', 'icu', 'general'] },
  burns: { label: 'Burns', priority: 2, beds: ['emergency', 'icu', 'general'] },
  poisoning: { label: 'Poisoning / overdose / snake bite', priority: 2, beds: ['emergency', 'icu', 'general'] },
  seizure: { label: 'Seizure / fits', priority: 2, beds: ['emergency', 'icu', 'general'] },
  pregnancy: { label: 'Pregnancy / labour emergency', priority: 2, beds: ['maternity', 'emergency', 'general'] },
  fall: { label: 'Fall (elderly)', priority: 3, beds: ['emergency', 'general'] },
  high_fever: { label: 'High fever', priority: 3, beds: ['emergency', 'general'] },
  child_illness: { label: 'Sick child', priority: 3, beds: ['pediatric', 'emergency', 'general'] },
  other: { label: 'Other', priority: 4, beds: ['emergency', 'general'] },
};

const PRIORITY_LABELS = { 1: 'Critical', 2: 'Serious', 3: 'Urgent', 4: 'Stable' };

/**
 * @param {{ condition: string, isConscious: boolean, breathingDifficulty: boolean, severeBleeding: boolean, age?: number|null }} input
 * @returns {{ priority: 1|2|3|4, label: string, bedCategories: string[], reasons: string[] }}
 */
function triage({ condition, isConscious = true, breathingDifficulty = false, severeBleeding = false, age = null }) {
  const rule = CONDITIONS[condition] ?? CONDITIONS.other;
  let priority = rule.priority;
  const reasons = [rule.label];
  const beds = [...rule.beds];

  if (!isConscious) {
    priority = 1;
    reasons.push('Not conscious');
    beds.unshift('icu');
  }
  if (breathingDifficulty) {
    priority = 1;
    reasons.push('Breathing difficulty');
    beds.unshift('oxygen', 'ventilator');
  }
  if (severeBleeding) {
    priority = Math.min(priority, 1);
    reasons.push('Severe bleeding');
  }
  // Older and very young patients deteriorate faster: move up one level
  if (typeof age === 'number' && (age >= 60 || age < 5) && priority > 1) {
    priority -= 1;
    reasons.push(age >= 60 ? 'Senior citizen' : 'Young child');
    if (age < 5) beds.unshift('pediatric');
  }

  return {
    priority,
    label: PRIORITY_LABELS[priority],
    bedCategories: [...new Set(beds)],
    reasons,
  };
}

module.exports = { triage, CONDITIONS, PRIORITY_LABELS };
