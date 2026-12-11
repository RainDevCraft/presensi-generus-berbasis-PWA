import {
  ALL_GENERUS_CLASSES,
  CLASS_LABELS,
  type Attendance,
  type AttendanceLog,
  type Desa,
  type EventItem,
  type Generus,
  type GenerusClass,
  type Kelompok,
} from '../types/database';
import {
  ACTION_TYPE_LABELS,
  ATTENDANCE_STATUS_LABELS,
  formatTargetClassesLabel,
  getEventScopeLabel,
  getRegionLookup,
} from './attendancePermissions';

export interface AttendanceReportRow extends Attendance {
  generus: Pick<Generus, 'id' | 'full_name' | 'gender' | 'class_level' | 'qr_token'> | null;
}

export interface AttendanceSummaryStats {
  total: number;
  hadir: number;
  izin: number;
  alfa: number;
  belumHadir: number;
  pctHadir: number;
  pctIzin: number;
  pctAlfa: number;
}

export interface ClassBreakdownRow extends AttendanceSummaryStats {
  classLevel: GenerusClass;
  classLabel: string;
}

export interface KelompokReportGroup {
  kelompokId: string;
  kelompokName: string;
  desaId: string;
  desaName: string;
  summary: AttendanceSummaryStats;
  classBreakdown: ClassBreakdownRow[];
  rows: AttendanceReportRow[];
}

export interface DesaReportGroup {
  desaId: string;
  desaName: string;
  summary: AttendanceSummaryStats;
  classBreakdown: ClassBreakdownRow[];
  kelompokGroups: KelompokReportGroup[];
}

export interface HierarchicalReportData {
  overallSummary: AttendanceSummaryStats;
  overallClassBreakdown: ClassBreakdownRow[];
  desaGroups: DesaReportGroup[];
}

export function computeSummaryStats(rows: AttendanceReportRow[]): AttendanceSummaryStats {
  const total = rows.length;
  let hadir = 0;
  let izin = 0;
  let alfa = 0;
  let belumHadir = 0;

  for (const r of rows) {
    if (r.status === 'hadir') hadir += 1;
    else if (r.status === 'izin') izin += 1;
    else if (r.status === 'alfa') alfa += 1;
    else belumHadir += 1;
  }

  return {
    total,
    hadir,
    izin,
    alfa,
    belumHadir,
    pctHadir: total > 0 ? Math.round((hadir / total) * 100) : 0,
    pctIzin: total > 0 ? Math.round((izin / total) * 100) : 0,
    pctAlfa: total > 0 ? Math.round((alfa / total) * 100) : 0,
  };
}

export function buildClassBreakdown(
  rows: AttendanceReportRow[],
  targetClasses?: GenerusClass[] | null,
): ClassBreakdownRow[] {
  const presentClasses = new Set<GenerusClass>();
  if (targetClasses && targetClasses.length > 0) {
    for (const c of targetClasses) presentClasses.add(c);
  } else {
    for (const c of ALL_GENERUS_CLASSES) presentClasses.add(c);
  }
  for (const r of rows) {
    presentClasses.add(r.generus?.class_level ?? 'muda_mudi');
  }

  const ordered = ALL_GENERUS_CLASSES.filter((c) => presentClasses.has(c));

  return ordered.map((cls) => {
    const classRows = rows.filter(
      (r) => (r.generus?.class_level ?? 'muda_mudi') === cls,
    );
    return {
      classLevel: cls,
      classLabel: CLASS_LABELS[cls],
      ...computeSummaryStats(classRows),
    };
  });
}

export function buildHierarchicalReportData(
  attendances: AttendanceReportRow[],
  desas: Desa[],
  kelompoks: Kelompok[],
  targetClasses?: GenerusClass[] | null,
): HierarchicalReportData {
  const {desaMap, kelompokMap} = getRegionLookup(desas, kelompoks);
  const overallSummary = computeSummaryStats(attendances);
  const overallClassBreakdown = buildClassBreakdown(attendances, targetClasses);

  const byDesa = new Map<string, AttendanceReportRow[]>();
  for (const row of attendances) {
    const arr = byDesa.get(row.desa_id) ?? [];
    arr.push(row);
    byDesa.set(row.desa_id, arr);
  }

  const desaGroups: DesaReportGroup[] = Array.from(byDesa.entries())
    .map(([desaId, desaRows]) => {
      const desaName = desaMap.get(desaId) ?? '-';
      const byKelompok = new Map<string, AttendanceReportRow[]>();
      for (const row of desaRows) {
        const arr = byKelompok.get(row.kelompok_id) ?? [];
        arr.push(row);
        byKelompok.set(row.kelompok_id, arr);
      }

      const kelompokGroups: KelompokReportGroup[] = Array.from(byKelompok.entries())
        .map(([kelompokId, kelRows]) => {
          const sortedRows = [...kelRows].sort((a, b) =>
            (a.generus?.full_name ?? '').localeCompare(b.generus?.full_name ?? '', 'id'),
          );
          return {
            kelompokId,
            kelompokName: kelompokMap.get(kelompokId) ?? '-',
            desaId,
            desaName,
            summary: computeSummaryStats(sortedRows),
            classBreakdown: buildClassBreakdown(sortedRows, targetClasses),
            rows: sortedRows,
          };
        })
        .sort((a, b) => a.kelompokName.localeCompare(b.kelompokName, 'id'));

      return {
        desaId,
        desaName,
        summary: computeSummaryStats(desaRows),
        classBreakdown: buildClassBreakdown(desaRows, targetClasses),
        kelompokGroups,
      };
    })
    .sort((a, b) => a.desaName.localeCompare(b.desaName, 'id'));

  return {
    overallSummary,
    overallClassBreakdown,
    desaGroups,
  };
}

export async function exportEventPDF(params: {
  event: EventItem;
  attendances: AttendanceReportRow[];
  logs: AttendanceLog[];
  desas: Desa[];
  kelompoks: Kelompok[];
  viewerLabel?: string;
  pageBreakPerKelompok?: boolean;
  restrictToKelompokId?: string | null;
}): Promise<void> {
  const {
    event,
    attendances,
    logs,
    desas,
    kelompoks,
    viewerLabel,
    pageBreakPerKelompok = false,
    restrictToKelompokId = null,
  } = params;

  const {default: jsPDF} = await import('jspdf');
  const {default: autoTable} = await import('jspdf-autotable');

  const {desaMap, kelompokMap} = getRegionLookup(desas, kelompoks);
  const isKelompokScopedView = Boolean(restrictToKelompokId);
  const scopedAttendances = restrictToKelompokId
    ? attendances.filter((a) => a.kelompok_id === restrictToKelompokId)
    : attendances;
  const scopedAttendanceIds = new Set(scopedAttendances.map((a) => a.id));
  const scopedLogs = restrictToKelompokId
    ? logs.filter((l) => scopedAttendanceIds.has(l.attendance_id))
    : logs;

  const {overallSummary, overallClassBreakdown, desaGroups} = buildHierarchicalReportData(
    scopedAttendances,
    desas,
    kelompoks,
    event.target_classes,
  );

  const restrictedKelompokObj = restrictToKelompokId
    ? kelompoks.find((k) => k.id === restrictToKelompokId) ?? null
    : null;
  const restrictedKelompokName = restrictedKelompokObj?.name ?? kelompokMap.get(restrictToKelompokId ?? '') ?? 'Kelompok';
  const restrictedDesaName = restrictedKelompokObj
    ? desaMap.get(restrictedKelompokObj.desa_id) ?? '-'
    : '-';

  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});

  const getFinalY = (fallback: number) =>
    (doc as unknown as {lastAutoTable?: {finalY: number}}).lastAutoTable?.finalY ?? fallback;

  const ensureSpace = (currentY: number, neededMm: number): number => {
    if (currentY + neededMm > 274) {
      doc.addPage();
      return 16;
    }
    return currentY;
  };

  const renderSummaryAndClassTables = (
    startY: number,
    summary: AttendanceSummaryStats,
    classRows: ClassBreakdownRow[],
    sectionNote?: string,
  ): number => {
    let y = ensureSpace(startY, 44);

    autoTable(doc, {
      startY: y,
      head: [['Total Target', 'Hadir', 'Izin', 'Alfa', '% Hadir', '% Izin', '% Alfa']],
      body: [
        [
          String(summary.total),
          String(summary.hadir),
          String(summary.izin),
          String(summary.alfa),
          `${summary.pctHadir}%`,
          `${summary.pctIzin}%`,
          `${summary.pctAlfa}%`,
        ],
      ],
      theme: 'grid',
      headStyles: {fillColor: [6, 78, 59], textColor: 255, fontSize: 8, halign: 'center'},
      bodyStyles: {fontSize: 9.5, fontStyle: 'bold', halign: 'center', textColor: [15, 23, 42]},
      margin: {left: 14, right: 14},
    });

    y = getFinalY(y + 18) + 3;

    if (summary.belumHadir > 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(180, 83, 9);
      doc.text(
        sectionNote ??
          `Catatan: ${summary.belumHadir} peserta masih berstatus Belum Hadir karena acara masih berlangsung.`,
        14,
        y + 2,
      );
      y += 6;
    }

    y = ensureSpace(y, 30);

    autoTable(doc, {
      startY: y,
      head: [['Rincian Kelas', 'Target', 'Hadir', 'Izin', 'Alfa', '% Hadir', '% Izin', '% Alfa']],
      body: classRows.map((c) => [
        c.classLabel,
        String(c.total),
        String(c.hadir),
        String(c.izin),
        String(c.alfa),
        `${c.pctHadir}%`,
        `${c.pctIzin}%`,
        `${c.pctAlfa}%`,
      ]),
      theme: 'striped',
      headStyles: {fillColor: [30, 41, 59], textColor: 255, fontSize: 8},
      bodyStyles: {fontSize: 8.2, textColor: [15, 23, 42]},
      columnStyles: {
        0: {halign: 'left'},
        1: {halign: 'center'},
        2: {halign: 'center'},
        3: {halign: 'center'},
        4: {halign: 'center'},
        5: {halign: 'center', fontStyle: 'bold'},
        6: {halign: 'center'},
        7: {halign: 'center'},
      },
      didParseCell: (data) => {
        if (data.section === 'head') {
          data.cell.styles.halign = data.column.index === 0 ? 'left' : 'center';
        }
      },
      margin: {left: 14, right: 14},
    });

    return getFinalY(y + 24);
  };

  const renderAttendeeTable = (startY: number, rows: AttendanceReportRow[]): number => {
    const y = ensureSpace(startY, 26);

    autoTable(doc, {
      startY: y,
      head: [['No', 'Nama Generus', 'L/P', 'Kelas', 'Status', 'Pencatat Terakhir']],
      body: rows.map((row, idx) => [
        String(idx + 1),
        row.generus?.full_name ?? 'Generus',
        row.generus?.gender ?? '-',
        row.generus?.class_level ? CLASS_LABELS[row.generus.class_level] : '-',
        ATTENDANCE_STATUS_LABELS[row.status],
        row.updated_by_name ? `${row.updated_by_name} (${row.updated_by_role ?? '-'})` : '-',
      ]),
      theme: 'grid',
      headStyles: {fillColor: [6, 78, 59], textColor: 255, fontSize: 8},
      bodyStyles: {fontSize: 8, textColor: [15, 23, 42]},
      columnStyles: {
        0: {halign: 'center', cellWidth: 10},
        2: {halign: 'center', cellWidth: 11},
        3: {cellWidth: 25},
        4: {cellWidth: 24},
      },
      margin: {left: 14, right: 14},
    });

    return getFinalY(y + 24);
  };

  const renderKelompokSection = (
    startY: number,
    kel: KelompokReportGroup,
    isFirstInSection: boolean,
  ): number => {
    let y = startY;
    if (pageBreakPerKelompok && !isFirstInSection) {
      doc.addPage();
      y = 16;
    } else {
      y = ensureSpace(y, 68);
    }

    doc.setFillColor(241, 245, 249);
    doc.rect(14, y, 182, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(6, 78, 59);
    doc.text(`Kelompok ${kel.kelompokName} — Desa ${kel.desaName}`, 17, y + 5.5);

    y = renderSummaryAndClassTables(y + 11, kel.summary, kel.classBreakdown);
    y = renderAttendeeTable(y + 5, kel.rows);

    return y + 8;
  };

  // Kop Laporan
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(0, 26, 210, 1.5, 'F');

  doc.setTextColor(167, 243, 208);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('LAPORAN REKAPITULASI PRESENSI PENGAJIAN MUDA-MUDI', 14, 10.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('Daerah Karanganyar Barat', 14, 19);

  // Event Metadata
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(event.title, 14, 37);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(71, 85, 105);

  const scopeText = getEventScopeLabel(event, desaMap, kelompokMap);
  const classScopeText = formatTargetClassesLabel(event.target_classes);
  const statusText = event.status === 'open' ? 'Berlangsung' : 'Ditutup';
  const printedAt = new Date().toLocaleString('id-ID');

  doc.text(`Tingkatan & Cakupan : ${scopeText}`, 14, 44);
  doc.text(`Target Kelas        : ${classScopeText}   |   Tanggal: ${event.event_date}   |   Status: ${statusText}`, 14, 49.5);
  doc.text(
    `Penyelenggara       : ${event.created_by_name}${event.closed_by_name ? `   |   Ditutup oleh: ${event.closed_by_name}` : ''}`,
    14,
    55,
  );
  doc.text(
    viewerLabel
      ? `Dicetak oleh        : ${viewerLabel} (${printedAt})`
      : `Waktu Cetak         : ${printedAt}`,
    14,
    60.5,
  );

  let cursorY = 66;
  if (isKelompokScopedView && event.level !== 'kelompok') {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(6, 78, 59);
    doc.text(
      `Cakupan Laporan     : Khusus Kelompok ${restrictedKelompokName} (Desa ${restrictedDesaName})`,
      14,
      65.5,
    );
    cursorY = 72;
  }

  // Overall Summary & Class Breakdown (Level-appropriate heading)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  const overallTitle = isKelompokScopedView
    ? `Ringkasan Kehadiran Kelompok ${restrictedKelompokName} (Desa ${restrictedDesaName})`
    : event.level === 'daerah'
      ? 'Ringkasan Keseluruhan Daerah'
      : event.level === 'desa'
        ? `Ringkasan Keseluruhan Desa ${desaMap.get(event.desa_id ?? '') ?? ''}`
        : `Ringkasan Kehadiran ${kelompokMap.get(event.kelompok_id ?? '') ?? 'Kelompok'}`;
  doc.text(overallTitle, 14, cursorY);

  cursorY = renderSummaryAndClassTables(
    cursorY + 3.5,
    overallSummary,
    overallClassBreakdown,
  );

  // Level-Specific Body
  if (isKelompokScopedView || event.level === 'kelompok') {
    cursorY = ensureSpace(cursorY + 8, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      isKelompokScopedView
        ? `Daftar Kehadiran Generus — Kelompok ${restrictedKelompokName}`
        : 'Daftar Kehadiran Generus',
      14,
      cursorY,
    );

    const sortedAll = [...scopedAttendances].sort((a, b) =>
      (a.generus?.full_name ?? '').localeCompare(b.generus?.full_name ?? '', 'id'),
    );
    cursorY = renderAttendeeTable(cursorY + 3.5, sortedAll);
  } else if (event.level === 'desa') {
    const allKelompoks = desaGroups.flatMap((d) => d.kelompokGroups);
    cursorY += 8;
    allKelompoks.forEach((kel, idx) => {
      cursorY = renderKelompokSection(cursorY, kel, idx === 0);
    });
  } else {
    // Daerah: Quick Comparison Table across Desas first, then dedicated section per Desa -> per Kelompok
    if (desaGroups.length > 1) {
      cursorY = ensureSpace(cursorY + 8, 34);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Perbandingan Kehadiran per Desa', 14, cursorY);

      autoTable(doc, {
        startY: cursorY + 3.5,
        head: [['Desa', 'Target', 'Hadir', 'Izin', 'Alfa', '% Hadir', '% Izin', '% Alfa']],
        body: desaGroups.map((d) => [
          `Desa ${d.desaName}`,
          String(d.summary.total),
          String(d.summary.hadir),
          String(d.summary.izin),
          String(d.summary.alfa),
          `${d.summary.pctHadir}%`,
          `${d.summary.pctIzin}%`,
          `${d.summary.pctAlfa}%`,
        ]),
        theme: 'striped',
        headStyles: {fillColor: [6, 78, 59], textColor: 255, fontSize: 8},
        bodyStyles: {fontSize: 8.5, textColor: [15, 23, 42]},
        columnStyles: {
          0: {halign: 'left'},
          1: {halign: 'center'},
          2: {halign: 'center'},
          3: {halign: 'center'},
          4: {halign: 'center'},
          5: {halign: 'center', fontStyle: 'bold'},
          6: {halign: 'center'},
          7: {halign: 'center'},
        },
        didParseCell: (data) => {
          if (data.section === 'head') {
            data.cell.styles.halign = data.column.index === 0 ? 'left' : 'center';
          }
        },
        margin: {left: 14, right: 14},
      });
      cursorY = getFinalY(cursorY + 28);
    }

    desaGroups.forEach((desaGroup) => {
      // Each Desa starts cleanly on a new page (just like a per-Desa report bundle)
      doc.addPage();
      let y = 16;

      doc.setFillColor(6, 78, 59);
      doc.rect(14, y, 182, 10, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(255, 255, 255);
      doc.text(`RINCIAN DESA ${desaGroup.desaName.toUpperCase()}`, 18, y + 6.8);

      y = renderSummaryAndClassTables(
        y + 13,
        desaGroup.summary,
        desaGroup.classBreakdown,
      );

      y += 7;
      desaGroup.kelompokGroups.forEach((kel, kIdx) => {
        y = renderKelompokSection(y, kel, kIdx === 0);
      });

      cursorY = y;
    });
  }

  // Audit Corrections Summary if any corrections exist
  const correctionLogs = scopedLogs.filter((l) => l.action_type === 'correction');
  if (correctionLogs.length > 0) {
    cursorY = ensureSpace(cursorY + 8, 34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Catatan Koreksi & Pembatalan Kehadiran', 14, cursorY);

    autoTable(doc, {
      startY: cursorY + 3.5,
      head: [['Waktu', 'Nama Generus', 'Perubahan', 'Pelaku', 'Alasan']],
      body: correctionLogs.map((l) => [
        new Date(l.created_at).toLocaleString('id-ID'),
        l.generus_name,
        `${ATTENDANCE_STATUS_LABELS[l.previous_status]} -> ${ATTENDANCE_STATUS_LABELS[l.new_status]}`,
        `${l.actor_name} (${l.actor_role})`,
        l.note ?? ACTION_TYPE_LABELS[l.action_type] ?? '-',
      ]),
      theme: 'striped',
      headStyles: {fillColor: [180, 83, 9], textColor: 255, fontSize: 8},
      bodyStyles: {fontSize: 7.5, textColor: [15, 23, 42]},
      margin: {left: 14, right: 14},
    });
  }

  // Page numbers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Halaman ${i} dari ${pageCount}`, 196, 290, {align: 'right'});
  }

  const safeTitle =
    event.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'acara';
  const safeKelompokSuffix =
    isKelompokScopedView && restrictedKelompokName
      ? `-${
          restrictedKelompokName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'kelompok'
        }`
      : '';
  doc.save(`rekap-${safeTitle}${safeKelompokSuffix}-${event.event_date}.pdf`);
}
