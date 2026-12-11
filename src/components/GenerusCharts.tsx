import React from 'react';

export interface GenerusChartStats {
  generusTotal: number;
  generusPutra: number;
  generusPutri: number;
  praRemajaPutra: number;
  praRemajaPutri: number;
  remajaPutra: number;
  remajaPutri: number;
  mudaMudiPutra: number;
  mudaMudiPutri: number;
}

interface ClassGenderRow {
  key: string;
  label: string;
  putra: number;
  putri: number;
}

export const GenerusCharts: React.FC<{stats: GenerusChartStats | null}> = ({stats}) => {
  if (!stats) {
    return (
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Memuat grafik komposisi generus...
        </p>
      </section>
    );
  }

  const rows: ClassGenderRow[] = [
    {
      key: 'pra_remaja',
      label: 'Pra-Remaja',
      putra: stats.praRemajaPutra,
      putri: stats.praRemajaPutri,
    },
    {
      key: 'remaja',
      label: 'Remaja',
      putra: stats.remajaPutra,
      putri: stats.remajaPutri,
    },
    {
      key: 'muda_mudi',
      label: 'Muda-Mudi',
      putra: stats.mudaMudiPutra,
      putri: stats.mudaMudiPutri,
    },
  ];

  const totalPutraPct =
    stats.generusTotal > 0 ? Math.round((stats.generusPutra / stats.generusTotal) * 100) : 0;
  const totalPutriPct = stats.generusTotal > 0 ? 100 - totalPutraPct : 0;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Rasio Putra &amp; Putri per Kelas
          </h3>
          <p className="hidden sm:block mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Proporsi jenis kelamin di masing-masing jenjang pembinaan
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm bg-emerald-800 dark:bg-emerald-500 shrink-0"
              aria-hidden="true"
            />
            <span>Putra (L)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm bg-amber-500 dark:bg-amber-400 shrink-0"
              aria-hidden="true"
            />
            <span>Putri (P)</span>
          </span>
        </div>
      </div>

      {stats.generusTotal === 0 ? (
        <div className="mt-4 flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400">
          Belum ada data generus aktif.
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {rows.map((row) => {
            const classTotal = row.putra + row.putri;
            const putraPct = classTotal > 0 ? Math.round((row.putra / classTotal) * 100) : 0;
            const putriPct = classTotal > 0 ? 100 - putraPct : 0;

            return (
              <div key={row.key} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {row.label}
                  </span>
                  <div className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-emerald-900 dark:text-emerald-400 font-semibold">
                      {row.putra} L ({putraPct}%)
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      {row.putri} P ({putriPct}%)
                    </span>
                  </div>
                </div>

                <div
                  className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                  role="img"
                  aria-label={`${row.label}: ${row.putra} Putra (${putraPct}%), ${row.putri} Putri (${putriPct}%)`}
                >
                  {classTotal > 0 && (
                    <>
                      <div
                        className="h-full bg-emerald-800 dark:bg-emerald-500 transition-all duration-300"
                        style={{width: `${putraPct}%`}}
                      />
                      <div
                        className="h-full bg-amber-500 dark:bg-amber-400 transition-all duration-300"
                        style={{width: `${putriPct}%`}}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })}

          <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Keseluruhan ({stats.generusTotal})
            </span>
            <span>
              <strong className="text-emerald-900 dark:text-emerald-400">
                {totalPutraPct}% Putra
              </strong>
              {' · '}
              <strong className="text-amber-700 dark:text-amber-400">
                {totalPutriPct}% Putri
              </strong>
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
