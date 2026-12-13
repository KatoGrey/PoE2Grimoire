import type { InlayHint, ParsedEquipment, PriorityStat } from '@shared/poe2-types'
import { gearHint } from './field-read'

/** Local practice cards run the same reader as a real scan without accessing
 * the game, changing settings or logging a check. */
export function practiceHint(scene: 'gloves' | 'weapon' | 'partial', cloud: boolean, icon?: string): InlayHint {
  const weapon = scene === 'weapon'
  const name = weapon ? 'Greatsword' : 'Torn Gloves'
  const goal = (label: string, min: number): PriorityStat => ({
    id: label, label, min, rank: 1, required: false
  })
  const title = { text: name, x: 70, y: 0, width: 120, height: 20 }
  const lines = (weapon ? [
    'Physical Damage: 70-110', 'Attacks per Second: 1.5', 'Critical Hit Chance: 5%',
    '+1 to Level of all Melee Skills', '12% increased Attack Speed'
  ] : [
    'Energy Shield: 10', 'Requires Level 16', '+10% to Fire Resistance', '+2 to Level of all Melee Skills',
    '15% increased Energy Shield', '+23 to Accuracy Rating',
    scene === 'partial' ? 'to maximum Life' : '+22 to maximum Life',
    '10% increased Critical Hit Chance', '+10% to Lightning Resistance'
  ]).map((text, i) => ({ text, x: 10, y: 32 + i * 23, width: 240, height: 16 }))
  const saved: ParsedEquipment = {
    kind: 'equipment', name: 'Saved sword', baseType: name, itemClass: 'Two Hand Swords',
    slotCandidates: ['Weapon'], rarity: 'rare', raw: '', requirements: {}, sockets: 0,
    implicits: [], explicits: [], runes: [], enchants: [], fractured: [], desecrated: [], corrupted: false,
    weaponDps: { physical: 120, total: 120, elemental: 0, chaos: 0, aps: 1.5 }
  }
  return gearHint({ name, icon, itemClass: weapon ? 'Two Hand Swords' : 'Gloves' }, title, lines, {
    cloud, gear: [], equipped: weapon ? { Weapon: saved } : {},
    goals: slot => slot === 'Weapon' ? [goal('Weapon DPS', 125)] : slot === 'Gloves'
      ? [goal('Maximum life', 30), goal('Level of all melee skills', 2)] : []
  })!
}
