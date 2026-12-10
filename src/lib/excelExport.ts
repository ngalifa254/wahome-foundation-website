import ExcelJS from "exceljs";

export type ExcelColumn = {
  header: string;
  key: string;
  width: number;
  kind?: "text" | "number" | "integer" | "date";
};

export type ExcelExportOptions = {
  filename: string;
  sheetName: string;
  title: string;
  columns: ExcelColumn[];
  rows: Array<Record<string, unknown>>;
  metadata?: Array<{label: string; value: string | Date; format?: "date" | "dateTime"}>;
};

const spreadsheetMimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function asText(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function asNairobiDate(value: unknown): Date | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
  } else if (typeof value === "string" || typeof value === "number") {
    value = new Date(value);
    if (Number.isNaN((value as Date).getTime())) return null;
  } else {
    return null;
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value as Date);
  const values = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
  // Excel dates carry no time-zone metadata; store Nairobi wall time as a
  // floating date so the displayed clock time matches the dashboard.
  return new Date(Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second));
}

export async function createExcelBuffer(options: ExcelExportOptions) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Wahome Foundation Admin";
  workbook.created = new Date();
  workbook.modified = new Date();

  const worksheet = workbook.addWorksheet(options.sheetName.slice(0, 31));
  const metadata = options.metadata || [];
  const headerRowNumber = metadata.length ? metadata.length + 3 : 1;
  worksheet.addRow([asText(options.title)]);
  worksheet.getRow(1).font = {bold: true, size: 16, color: {argb: "FF0F172A"}};

  metadata.forEach(({label, value, format}, index) => {
    const row = worksheet.addRow([asText(label), value instanceof Date ? asNairobiDate(value) : asText(value)]);
    row.getCell(1).font = {bold: true, color: {argb: "FF334155"}};
    if (value instanceof Date && row.getCell(2).value instanceof Date) {
      row.getCell(2).numFmt = format === "dateTime" ? "mmm,dd-yyyy hh:mm" : "mmm,dd-yyyy";
    }
    if (index === 0) row.height = 20;
  });
  if (metadata.length) worksheet.addRow([]);

  const header = worksheet.getRow(headerRowNumber);
  options.columns.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = asText(column.header);
    cell.font = {bold: true, color: {argb: "FFFFFFFF"}};
    cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: "FF0F766E"}};
    worksheet.getColumn(index + 1).width = Math.max(10, Math.min(60, column.width));
  });
  header.height = 22;

  for (const source of options.rows) {
    const row = worksheet.getRow(worksheet.rowCount + 1);
    options.columns.forEach((column, index) => {
      const cell = row.getCell(index + 1);
      const value = source[column.key];
      if (column.kind === "date") {
        cell.value = asNairobiDate(value);
        if (cell.value instanceof Date) cell.numFmt = "mmm,dd-yyyy";
      } else if (column.kind === "number") {
        cell.value = typeof value === "number" && Number.isFinite(value) ? value : null;
        cell.numFmt = "#,##0.00;[Red]-#,##0.00";
      } else if (column.kind === "integer") {
        cell.value = typeof value === "number" && Number.isFinite(value) ? value : null;
        cell.numFmt = "#,##0;[Red]-#,##0";
      } else {
        cell.value = asText(value);
      }
    });
  }

  worksheet.views = [{state: "frozen", ySplit: headerRowNumber}];
  if (options.rows.length) {
    worksheet.autoFilter = {
      from: {row: headerRowNumber, column: 1},
      to: {row: headerRowNumber + options.rows.length, column: options.columns.length},
    };
  }

  return workbook.xlsx.writeBuffer();
}

export async function downloadExcel(options: ExcelExportOptions): Promise<void> {
  const buffer = await createExcelBuffer(options);
  const blob = new Blob([buffer], {type: spreadsheetMimeType});
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = options.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
