export interface ExchangeRequest {
  league: string
  /** English item name or currency id, like "Exalted Orb" or "exalted". */
  from: string
  to: string
}

export interface ExchangeRate {
  /** Destination items per one source item, weighted by actual source volume. */
  average: number
  /** False when a trade bound is missing or inconsistent. Only the average and volume are usable. */
  rangeComplete?: boolean
  low: number
  high: number
  /** Number of source items traded in this direct market during the hour. */
  volume: number
}

export interface ExchangeResponse extends ExchangeRequest {
  status: 'traded' | 'empty' | 'unavailable' | 'unsupported'
  /** UTC start of the completed hour, in milliseconds since epoch. */
  hour?: number
  retryAt?: number
  rate?: ExchangeRate
  reciprocal?: ExchangeRate
}

// GGG publishes immutable base IDs. Keep core currencies usable even before
// game data has loaded or when the selected league has no poe.ninja overview.
// Each row is the English name, Metadata/Items/Currency/Currency suffix and
// optional public currency shorthand. Other items resolve from local game data.
export const currencyCatalog = [
  ['Divine Orb', 'ModValues', 'divine'],
  ['Exalted Orb', 'AddModToRare', 'exalted'],
  ['Chaos Orb', 'RerollRare', 'chaos'],
  ['Orb of Alchemy', 'UpgradeToRare', 'alch'],
  ['Orb of Annulment', 'RemoveMod', 'annul'],
  ['Regal Orb', 'UpgradeMagicToRare', 'regal'],
  ['Vaal Orb', 'Corrupt', 'vaal'],
  ['Mirror of Kalandra', 'Duplicate', 'mirror'],
  ["Arcanist's Etcher", 'MagicQuality', 'etcher'],
  ["Armourer's Scrap", 'ArmourQuality', 'scrap'],
  ["Artificer's Orb", 'AddEquipmentSocket', 'artificers'],
  ["Artificer's Shard", 'AddEquipmentSocketShard'],
  ["Blacksmith's Whetstone", 'WeaponQuality', 'whetstone'],
  ['Chance Shard', 'UpgradeRandomlyShard'],
  ['Fracturing Orb', 'FractureRare'],
  ["Gemcutter's Prism", 'GemQuality', 'gcp'],
  ["Glassblower's Bauble", 'FlaskQuality', 'bauble'],
  ['Greater Chaos Orb', 'RerollRare2'],
  ['Greater Exalted Orb', 'AddModToRare2'],
  ["Greater Jeweller's Orb", 'AddSkillGemSocket4'],
  ['Greater Orb of Augmentation', 'AddModToMagic2'],
  ['Greater Orb of Transmutation', 'UpgradeToMagic2'],
  ['Greater Regal Orb', 'UpgradeMagicToRare2'],
  ["Hinekora's Lock", 'HinekorasLock'],
  ["Lesser Jeweller's Orb", 'AddSkillGemSocket3'],
  ['Orb of Augmentation', 'AddModToMagic', 'aug'],
  ['Orb of Chance', 'UpgradeRandomly', 'chance'],
  ['Orb of Transmutation', 'UpgradeToMagic', 'transmute'],
  ['Perfect Chaos Orb', 'RerollRare3'],
  ['Perfect Exalted Orb', 'AddModToRare3'],
  ["Perfect Jeweller's Orb", 'AddSkillGemSocket5'],
  ['Perfect Orb of Augmentation', 'AddModToMagic3'],
  ['Perfect Orb of Transmutation', 'UpgradeToMagic3'],
  ['Perfect Regal Orb', 'UpgradeMagicToRare3'],
  ['Regal Shard', 'UpgradeMagicToRareShard'],
  ['Scroll of Wisdom', 'Identification', 'wisdom'],
  ['Transmutation Shard', 'UpgradeToMagicShard']
] as const
export const exchangeCurrencies: readonly string[] = currencyCatalog.map(([name]) => name)
