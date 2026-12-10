export interface MaterialCatalogItem {
  name: string;
  subtypes: string[];
}

export interface MaterialCatalog {
  materialComposition: MaterialCatalogItem[];
  fabricTypes: MaterialCatalogItem[];
  textileTraditions: MaterialCatalogItem[];
}

const MATERIAL_COMPOSITION: MaterialCatalogItem[] = [
  { name: 'Acetate', subtypes: ['Acetate Satin', 'Triacetate'] },
  { name: 'Acrylic', subtypes: ['Acrylic Knit', 'Acrylic Wool Blend', 'Acrylic Rib'] },
  { name: 'Alpaca', subtypes: ['Baby Alpaca', 'Alpaca Blend'] },
  { name: 'Art Silk', subtypes: ['Art Silk Satin', 'Art Silk Georgette', 'Art Silk Brocade'] },
  { name: 'Bamboo', subtypes: ['Bamboo Viscose', 'Bamboo Cotton'] },
  { name: 'Bemberg / Cupro', subtypes: ['Pure Cupro', 'Cupro Blend'] },
  { name: 'Cashmere', subtypes: ['Pure Cashmere', 'Cashmere Blend'] },
  {
    name: 'Cotton',
    subtypes: [
      'Organic Cotton',
      'Egyptian Cotton',
      'Pima Cotton',
      'Combed Cotton',
      'Carded Cotton',
      'Mercerised Cotton',
      'Slub Cotton',
      'Recycled Cotton',
    ],
  },
  { name: 'Elastane / Spandex', subtypes: ['Lycra Blend', 'Cotton Spandex', 'Polyester Spandex'] },
  { name: 'Hemp', subtypes: ['Pure Hemp', 'Hemp Cotton', 'Hemp Linen'] },
  { name: 'Jute', subtypes: ['Pure Jute', 'Jute Cotton Blend'] },
  { name: 'Leather', subtypes: ['Genuine Leather', 'Suede Leather'] },
  { name: 'Linen', subtypes: ['Pure Linen', 'Linen Cotton', 'Linen Viscose', 'Linen Blend'] },
  { name: 'Lyocell / Tencel', subtypes: ['Pure Lyocell', 'Tencel Cotton', 'Tencel Blend'] },
  { name: 'Modal', subtypes: ['Pure Modal', 'Modal Cotton', 'Modal Spandex'] },
  { name: 'Nylon / Polyamide', subtypes: ['Pure Nylon', 'Nylon Spandex', 'Nylon Mesh'] },
  { name: 'Polyester', subtypes: ['Recycled Polyester', 'Micro Polyester', 'Polyester Blend'] },
  { name: 'Ramie', subtypes: ['Pure Ramie', 'Ramie Cotton'] },
  { name: 'Rayon / Viscose', subtypes: ['Rayon', 'Viscose', 'Rayon Slub', 'Rayon Blend'] },
  {
    name: 'Silk',
    subtypes: [
      'Mulberry Silk',
      'Tussar Silk',
      'Eri Silk',
      'Muga Silk',
      'Raw Silk',
      'Dupion Silk',
      'Noil Silk',
    ],
  },
  { name: 'Wool', subtypes: ['Merino Wool', 'Lambswool', 'Angora Wool', 'Mohair', 'Wool Blend'] },
];

const FABRIC_TYPES: MaterialCatalogItem[] = [
  { name: 'Batiste', subtypes: ['Cotton Batiste', 'Linen Batiste'] },
  { name: 'Brocade', subtypes: ['Silk Brocade', 'Cotton Brocade', 'Zari Brocade'] },
  { name: 'Cambric', subtypes: ['Cotton Cambric', 'Printed Cambric'] },
  { name: 'Canvas', subtypes: ['Cotton Canvas', 'Polyester Canvas'] },
  { name: 'Chanderi', subtypes: ['Cotton Chanderi', 'Silk Chanderi', 'Chanderi Blend'] },
  { name: 'Chambray', subtypes: ['Cotton Chambray', 'Linen Chambray'] },
  { name: 'Chiffon', subtypes: ['Silk Chiffon', 'Polyester Chiffon', 'Georgette Chiffon'] },
  { name: 'Chintz', subtypes: ['Printed Chintz', 'Glazed Chintz'] },
  { name: 'Corduroy', subtypes: ['Fine Wale', 'Wide Wale', 'Stretch Corduroy'] },
  { name: 'Crepe', subtypes: ['Moss Crepe', 'Bubble Crepe', 'Satin Crepe', 'Georgette Crepe'] },
  { name: 'Crochet', subtypes: ['Cotton Crochet', 'Wool Crochet'] },
  { name: 'Damask', subtypes: ['Silk Damask', 'Cotton Damask'] },
  { name: 'Denim', subtypes: ['Stretch Denim', 'Raw Denim', 'Washed Denim', 'Lightweight Denim'] },
  { name: 'Dobby', subtypes: ['Cotton Dobby', 'Silk Dobby'] },
  { name: 'Eyelet', subtypes: ['Cotton Eyelet', 'Embroidered Eyelet'] },
  { name: 'Faux Fur', subtypes: ['Short Pile', 'Long Pile'] },
  { name: 'Felt', subtypes: ['Wool Felt', 'Synthetic Felt'] },
  { name: 'Flannel', subtypes: ['Cotton Flannel', 'Wool Flannel'] },
  { name: 'Fleece', subtypes: ['Polar Fleece', 'Microfleece'] },
  { name: 'Gabardine', subtypes: ['Cotton Gabardine', 'Wool Gabardine'] },
  {
    name: 'Georgette',
    subtypes: ['Silk Georgette', 'Polyester Georgette', 'Jacquard Georgette', 'Crinkle Georgette'],
  },
  { name: 'Gingham', subtypes: ['Cotton Gingham', 'Polyester Gingham'] },
  { name: 'Gauze', subtypes: ['Cotton Gauze', 'Double Gauze'] },
  { name: 'Jacquard', subtypes: ['Cotton Jacquard', 'Silk Jacquard', 'Polyester Jacquard'] },
  { name: 'Jersey', subtypes: ['Cotton Jersey', 'Single Jersey', 'Double Jersey', 'Rib Jersey'] },
  {
    name: 'Lace',
    subtypes: ['Chantilly Lace', 'Guipure Lace', 'Crochet Lace', 'Net Lace', 'Embroidered Lace'],
  },
  { name: 'Mesh', subtypes: ['Power Mesh', 'Stretch Mesh', 'Polyester Mesh'] },
  { name: 'Muslin', subtypes: ['Cotton Muslin', 'Fine Muslin', 'Jamdani Muslin'] },
  { name: 'Net', subtypes: ['Soft Net', 'Hard Net', 'Nylon Net', 'Embroidered Net'] },
  { name: 'Organza', subtypes: ['Silk Organza', 'Polyester Organza', 'Tissue Organza'] },
  { name: 'Ottoman', subtypes: ['Cotton Ottoman', 'Polyester Ottoman'] },
  { name: 'Oxford', subtypes: ['Cotton Oxford', 'Oxford Blend'] },
  { name: 'Piqué', subtypes: ['Cotton Piqué', 'Double Piqué'] },
  { name: 'Poplin', subtypes: ['Cotton Poplin', 'Polyester Poplin'] },
  {
    name: 'Satin',
    subtypes: ['Silk Satin', 'Cotton Satin', 'Polyester Satin', 'Stretch Satin', 'Charmeuse Satin'],
  },
  { name: 'Seersucker', subtypes: ['Cotton Seersucker', 'Polyester Seersucker'] },
  { name: 'Shantung', subtypes: ['Silk Shantung', 'Synthetic Shantung'] },
  { name: 'Suede', subtypes: ['Genuine Suede', 'Faux Suede', 'Micro Suede'] },
  { name: 'Taffeta', subtypes: ['Silk Taffeta', 'Polyester Taffeta'] },
  { name: 'Terry', subtypes: ['Cotton Terry', 'French Terry'] },
  { name: 'Tissue', subtypes: ['Silk Tissue', 'Organza Tissue', 'Metallic Tissue'] },
  { name: 'Tulle', subtypes: ['Soft Tulle', 'Bridal Tulle', 'Embroidered Tulle'] },
  { name: 'Tweed', subtypes: ['Wool Tweed', 'Cotton Tweed'] },
  { name: 'Twill', subtypes: ['Cotton Twill', 'Denim Twill', 'Wool Twill'] },
  { name: 'Velour', subtypes: ['Cotton Velour', 'Stretch Velour'] },
  { name: 'Velvet', subtypes: ['Silk Velvet', 'Cotton Velvet', 'Crushed Velvet', 'Stretch Velvet'] },
  { name: 'Voile', subtypes: ['Cotton Voile', 'Linen Voile', 'Polyester Voile'] },
];

const TEXTILE_TRADITIONS: MaterialCatalogItem[] = [
  { name: 'Ajrakh', subtypes: ['Cotton Ajrakh', 'Modal Ajrakh', 'Silk Ajrakh'] },
  { name: 'Bandhani', subtypes: ['Cotton Bandhani', 'Silk Bandhani', 'Georgette Bandhani'] },
  {
    name: 'Banarasi',
    subtypes: ['Katan Silk', 'Organza Banarasi', 'Georgette Banarasi', 'Shattir Banarasi'],
  },
  { name: 'Bhagalpuri', subtypes: ['Tussar Silk', 'Ghicha Silk'] },
  { name: 'Chikankari', subtypes: ['Cotton Chikankari', 'Georgette Chikankari', 'Muslin Chikankari'] },
  { name: 'Ikat', subtypes: ['Cotton Ikat', 'Silk Ikat', 'Pochampally Ikat'] },
  { name: 'Jamdani', subtypes: ['Cotton Jamdani', 'Silk Jamdani'] },
  { name: 'Kalamkari', subtypes: ['Cotton Kalamkari', 'Silk Kalamkari'] },
  { name: 'Kanchipuram', subtypes: ['Pure Silk', 'Silk Blend'] },
  { name: 'Kota Doria', subtypes: ['Cotton Kota', 'Silk Kota'] },
  { name: 'Maheshwari', subtypes: ['Cotton Maheshwari', 'Silk Cotton Maheshwari'] },
  { name: 'Mashru', subtypes: ['Silk Cotton Mashru', 'Cotton Mashru'] },
  { name: 'Paithani', subtypes: ['Pure Silk Paithani', 'Silk Blend Paithani'] },
  { name: 'Patola', subtypes: ['Single Ikat Patola', 'Double Ikat Patola'] },
  { name: 'Phulkari', subtypes: ['Cotton Phulkari', 'Silk Phulkari'] },
  { name: 'Sambalpuri', subtypes: ['Cotton Sambalpuri', 'Silk Sambalpuri'] },
];

function byName(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base' });
}

function sortedGroup(items: MaterialCatalogItem[]): MaterialCatalogItem[] {
  const sorted = items
    .map((item) => ({
      name: item.name,
      subtypes: [...item.subtypes].sort(byName),
    }))
    .sort((a, b) => byName(a.name, b.name));
  sorted.push({ name: 'Other', subtypes: [] });
  return sorted;
}

export function materialCatalog(): MaterialCatalog {
  return {
    materialComposition: sortedGroup(MATERIAL_COMPOSITION),
    fabricTypes: sortedGroup(FABRIC_TYPES),
    textileTraditions: sortedGroup(TEXTILE_TRADITIONS),
  };
}

export const TEXTILE_FIELD_MAX = 120;

const TEXTILE_KEYS = [
  'materialComposition',
  'materialCompositionSubtype',
  'fabricType',
  'fabricTypeSubtype',
  'textileTradition',
  'textileTraditionSubtype',
] as const;

function cleanText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value == null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, TEXTILE_FIELD_MAX);
  return trimmed.length ? trimmed : null;
}

function pairLabel(parent: unknown, subtype: unknown): string | null {
  const left = typeof parent === 'string' ? parent : '';
  const right = typeof subtype === 'string' ? subtype : '';
  if (!left && !right) return null;
  if (left && right) return `${left} · ${right}`;
  return left || right;
}

/** Trim textile fields and refresh the legacy `material` display string when they are sent. */
export function normalizeTextileFields(data: Record<string, unknown>): void {
  const present = TEXTILE_KEYS.some((key) => Object.prototype.hasOwnProperty.call(data, key));
  if (!present) return;
  for (const key of TEXTILE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
    const cleaned = cleanText(data[key]);
    if (cleaned !== undefined) data[key] = cleaned;
  }
  const parts = [
    pairLabel(data.materialComposition, data.materialCompositionSubtype),
    pairLabel(data.fabricType, data.fabricTypeSubtype),
    pairLabel(data.textileTradition, data.textileTraditionSubtype),
  ].filter((part): part is string => !!part);
  if (parts.length) data.material = parts.join('; ');
}
