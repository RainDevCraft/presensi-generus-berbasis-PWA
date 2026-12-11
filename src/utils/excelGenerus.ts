import type {Desa, Generus, GenerusClass, Kelompok, Profile} from '../types/database';

export interface ParsedGenerusRow {
  rowNumber: number;
  fullName: string;
  gender: 'L' | 'P';
  classLevel: GenerusClass;
  desaId: string;
  desaName: string;
  kelompokId: string;
  kelompokName: string;
}

export interface ImportDuplicateRow {
  rowNumber: number;
  rawName: string;
  reason: string;
  row: ParsedGenerusRow;
}

export interface ImportValidationResult {
  validRows: ParsedGenerusRow[];
  duplicates: ImportDuplicateRow[];
  errors: {rowNumber: number; rawName: string; reason: string}[];
}

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;

export function buildGenerusUniqueKey(
  fullName: string,
  gender: 'L' | 'P',
  kelompokId: string,
): string {
  const normalized = fullName.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${normalized}::${gender}::${kelompokId}`;
}

export async function downloadGenerusExcelTemplate(
  desas: Desa[],
  kelompoks: Kelompok[],
  profile: Profile,
): Promise<void> {
  const {default: writeXlsxFile} = await import('write-excel-file/browser');
  type SheetData = import('write-excel-file/browser').SheetData;

  const scopedDesas =
    profile.role === 'super_admin' || profile.role === 'admin_daerah'
      ? desas
      : desas.filter((d) => d.id === profile.desa_id);

  const scopedKelompoks =
    profile.role === 'admin_kelompok'
      ? kelompoks.filter((k) => k.id === profile.kelompok_id)
      : profile.role === 'admin_desa'
        ? kelompoks.filter((k) => k.desa_id === profile.desa_id)
        : kelompoks;

  const sampleKelompok = scopedKelompoks[0];
  const sampleDesa =
    scopedDesas.find((d) => d.id === sampleKelompok?.desa_id) ?? scopedDesas[0];

  const headerCell = (value: string) => ({
    value,
    fontWeight: 'bold' as const,
  });

  const templateData: SheetData = [
    [
      headerCell('Nama Lengkap'),
      headerCell('Jenis Kelamin (L/P)'),
      headerCell('Kelas (Pra-Remaja / Remaja / Muda-Mudi)'),
      headerCell('Desa'),
      headerCell('Kelompok'),
    ],
    [
      {value: 'Contoh: Ahmad Fauzi', type: String},
      {value: 'L', type: String},
      {value: 'Remaja', type: String},
      {value: sampleDesa?.name ?? 'Jaten', type: String},
      {value: sampleKelompok?.name ?? 'Bulu Utara', type: String},
    ],
    [
      {value: 'Contoh: Siti Aisyah', type: String},
      {value: 'P', type: String},
      {value: 'Muda-Mudi', type: String},
      {value: sampleDesa?.name ?? 'Jaten', type: String},
      {value: sampleKelompok?.name ?? 'Bulu Utara', type: String},
    ],
  ];

  const desaMap = new Map(desas.map((d) => [d.id, d.name]));
  const refDataRows: SheetData =
    scopedKelompoks.length > 0
      ? scopedKelompoks.map((k) => [
          {value: desaMap.get(k.desa_id) ?? '-', type: String},
          {value: k.name, type: String},
          {value: 'Pra-Remaja | Remaja | Muda-Mudi', type: String},
        ])
      : [
          [
            {value: 'Belum ada kelompok', type: String},
            {value: '-', type: String},
            {value: 'Pra-Remaja | Remaja | Muda-Mudi', type: String},
          ],
        ];

  const refData: SheetData = [
    [
      headerCell('Desa'),
      headerCell('Kelompok'),
      headerCell('Pilihan Kelas Valid'),
    ],
    ...refDataRows,
  ];

  await writeXlsxFile([
    {
      sheet: 'Template Generus',
      data: templateData,
      columns: [{width: 30}, {width: 22}, {width: 38}, {width: 22}, {width: 26}],
    },
    {
      sheet: 'Referensi Wilayah',
      data: refData,
      columns: [{width: 24}, {width: 28}, {width: 36}],
    },
  ]).toFile('template-import-generus.xlsx');
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

function parseGender(raw: unknown): 'L' | 'P' | null {
  const val = normalizeText(raw).toUpperCase();
  if (val === 'L' || val === 'LAKI-LAKI' || val === 'LAKI LAKI' || val === 'PUTRA') {
    return 'L';
  }
  if (val === 'P' || val === 'PEREMPUAN' || val === 'PUTRI') {
    return 'P';
  }
  return null;
}

function parseClassLevel(raw: unknown): GenerusClass | 'EMPTY' | null {
  const val = normalizeText(raw).toLowerCase().replace(/[\s_-]+/g, '');
  if (!val) return 'EMPTY';
  if (val === 'praremaja' || val === 'pra') return 'pra_remaja';
  if (val === 'remaja') return 'remaja';
  if (val === 'mudamudi' || val === 'mm') return 'muda_mudi';
  return null;
}

function detectCsvDelimiter(headerLine: string): string {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semicolons += 1;
    }
  }
  return semicolons > commas ? ';' : ',';
}

function parseCsvMatrix(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const firstNewline = cleanText.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? cleanText : cleanText.slice(0, firstNewline);
  const delimiter = detectCsvDelimiter(firstLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

export async function parseAndValidateGenerusExcel(
  file: File,
  desas: Desa[],
  kelompoks: Kelompok[],
  profile: Profile,
  existingGenerus: Pick<Generus, 'full_name' | 'gender' | 'kelompok_id'>[] = [],
): Promise<ImportValidationResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      validRows: [],
      duplicates: [],
      errors: [
        {
          rowNumber: 1,
          rawName: '-',
          reason: 'Ukuran file melebihi batas maksimal 5 MB.',
        },
      ],
    };
  }

  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.xls')) {
    return {
      validRows: [],
      duplicates: [],
      errors: [
        {
          rowNumber: 1,
          rawName: '-',
          reason:
            'Format .xls versi lama tidak didukung demi keamanan. Silakan simpan ulang sebagai .xlsx atau .csv.',
        },
      ],
    };
  }

  let matrix: unknown[][];
  if (lowerName.endsWith('.csv')) {
    const csvText = await file.text();
    matrix = parseCsvMatrix(csvText);
  } else if (lowerName.endsWith('.xlsx')) {
    const {readSheet} = await import('read-excel-file/browser');
    matrix = await readSheet(file);
  } else {
    return {
      validRows: [],
      duplicates: [],
      errors: [
        {
          rowNumber: 1,
          rawName: '-',
          reason: 'Format file harus .xlsx atau .csv.',
        },
      ],
    };
  }

  if (matrix.length === 0) {
    return {
      validRows: [],
      duplicates: [],
      errors: [{rowNumber: 1, rawName: '-', reason: 'File Excel/CSV kosong.'}],
    };
  }

  const headers = matrix[0].map((cell) => normalizeText(cell).toLowerCase());
  const dataRows = matrix.slice(1);

  if (dataRows.length === 0) {
    return {
      validRows: [],
      duplicates: [],
      errors: [{rowNumber: 2, rawName: '-', reason: 'Tidak ada baris data pada sheet pertama.'}],
    };
  }

  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      validRows: [],
      duplicates: [],
      errors: [
        {
          rowNumber: 1,
          rawName: '-',
          reason: `Jumlah baris melebihi batas maksimal ${MAX_IMPORT_ROWS} baris per file.`,
        },
      ],
    };
  }

  const findColumnIndex = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const nameColIdx = findColumnIndex(['nama']);
  const genderColIdx = findColumnIndex(['kelamin', 'gender', 'l/p']);
  const classColIdx = findColumnIndex(['kelas', 'class', 'jenjang']);
  const desaColIdx = findColumnIndex(['desa']);
  const kelompokColIdx = findColumnIndex(['kelompok']);

  const desaByLower = new Map(desas.map((d) => [d.name.toLowerCase().trim(), d]));
  const kelompokByKey = new Map(
    kelompoks.map((k) => [`${k.desa_id}::${k.name.toLowerCase().trim()}`, k]),
  );

  const existingKeys = new Set(
    existingGenerus.map((g) => buildGenerusUniqueKey(g.full_name, g.gender, g.kelompok_id)),
  );
  const seenInFile = new Set<string>();

  const validRows: ParsedGenerusRow[] = [];
  const duplicates: ImportDuplicateRow[] = [];
  const errors: {rowNumber: number; rawName: string; reason: string}[] = [];

  dataRows.forEach((row, index) => {
    const rowNumber = index + 2;
    const getCell = (colIdx: number) => (colIdx >= 0 ? row[colIdx] : '');

    const fullName = normalizeText(getCell(nameColIdx));
    const genderRaw = getCell(genderColIdx);
    const classRaw = getCell(classColIdx);
    const desaRaw = normalizeText(getCell(desaColIdx));
    const kelompokRaw = normalizeText(getCell(kelompokColIdx));

    if (!fullName && !desaRaw && !kelompokRaw) {
      return;
    }

    if (fullName.toLowerCase().startsWith('contoh:')) {
      return;
    }

    if (fullName.length < 2) {
      errors.push({rowNumber, rawName: fullName || '-', reason: 'Nama lengkap minimal 2 huruf.'});
      return;
    }

    const gender = parseGender(genderRaw);
    if (!gender) {
      errors.push({
        rowNumber,
        rawName: fullName,
        reason: 'Jenis kelamin harus diisi L/P (atau Putra/Putri).',
      });
      return;
    }

    const parsedClass = parseClassLevel(classRaw);
    if (parsedClass === null) {
      errors.push({
        rowNumber,
        rawName: fullName,
        reason: 'Kelas tidak valid. Isi dengan: Pra-Remaja, Remaja, atau Muda-Mudi.',
      });
      return;
    }
    const classLevel: GenerusClass = parsedClass === 'EMPTY' ? 'muda_mudi' : parsedClass;

    const desa = desaByLower.get(desaRaw.toLowerCase());
    if (!desa) {
      errors.push({
        rowNumber,
        rawName: fullName,
        reason: `Desa "${desaRaw || '-'}" tidak ditemukan di database.`,
      });
      return;
    }

    const kelompok = kelompokByKey.get(`${desa.id}::${kelompokRaw.toLowerCase()}`);
    if (!kelompok) {
      errors.push({
        rowNumber,
        rawName: fullName,
        reason: `Kelompok "${kelompokRaw || '-'}" tidak ditemukan di Desa ${desa.name}.`,
      });
      return;
    }

    if (profile.role === 'admin_desa' && desa.id !== profile.desa_id) {
      errors.push({
        rowNumber,
        rawName: fullName,
        reason: `Di luar cakupan wilayah Anda (hanya boleh Desa Anda sendiri).`,
      });
      return;
    }

    if (profile.role === 'admin_kelompok' && kelompok.id !== profile.kelompok_id) {
      errors.push({
        rowNumber,
        rawName: fullName,
        reason: `Di luar cakupan wilayah Anda (hanya boleh Kelompok Anda sendiri).`,
      });
      return;
    }

    const parsedRow: ParsedGenerusRow = {
      rowNumber,
      fullName,
      gender,
      classLevel,
      desaId: desa.id,
      desaName: desa.name,
      kelompokId: kelompok.id,
      kelompokName: kelompok.name,
    };

    const uniqueKey = buildGenerusUniqueKey(fullName, gender, kelompok.id);
    if (existingKeys.has(uniqueKey)) {
      duplicates.push({
        rowNumber,
        rawName: fullName,
        reason: `Sudah terdaftar di ${kelompok.name}, Desa ${desa.name}.`,
        row: parsedRow,
      });
      return;
    }

    if (seenInFile.has(uniqueKey)) {
      duplicates.push({
        rowNumber,
        rawName: fullName,
        reason: `Baris ganda di dalam file Excel yang sama.`,
        row: parsedRow,
      });
      return;
    }

    seenInFile.add(uniqueKey);
    validRows.push(parsedRow);
  });

  return {validRows, duplicates, errors};
}
