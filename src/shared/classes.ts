// Offline fallback for planner IDs. The live game dictionary takes precedence.
export const PLANNER_CLASSES = [
  ['IntFourb', 'Sorceress', { Sorceress1: 'Stormweaver', Sorceress2: 'Chronomancer', Sorceress3: 'Disciple of Varashta' }],
  ['IntFour', 'Witch', { Witch1: 'Infernalist', Witch2: 'Blood Mage', Witch3: 'Lich', Witch3b: 'Abyssal Lich' }],
  ['DexFour', 'Ranger', { Ranger1: 'Deadeye', Ranger3: 'Pathfinder' }],
  ['DexIntFourb', 'Monk', { Monk1: 'Martial Artist', Monk2: 'Invoker', Monk3: 'Acolyte of Chayula' }],
  ['StrFourb', 'Warrior', { Warrior1: 'Titan', Warrior2: 'Warbringer', Warrior3: 'Smith of Kitava' }],
  ['StrDexFourb', 'Mercenary', { Mercenary1: 'Tactician', Mercenary2: 'Witchhunter', Mercenary3: 'Gemling Legionnaire' }],
  ['DexFourb', 'Huntress', { Huntress1: 'Amazon', Huntress2: 'Spirit Walker', Huntress3: 'Ritualist' }],
  ['StrIntFourb', 'Druid', { Druid1: 'Oracle', Druid2: 'Shaman' }],
  ['DexIntFour', 'Shadow', { Shadow1: 'Assassin', Shadow2: 'Infiltrator' }],
  ['StrDexFour', 'Duelist', { Duelist1: 'Master at Arms', Duelist2: 'Knight' }]
] as const
