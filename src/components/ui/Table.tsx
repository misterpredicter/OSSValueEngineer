import type { ReactNode } from "react";

export interface TableColumn<Row> {
  key: string;
  header: ReactNode;
  /** Cell renderer. Receives the row and its index. */
  cell: (row: Row, index: number) => ReactNode;
  align?: "left" | "right" | "center";
  width?: string | number;
}

export interface TableProps<Row> {
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  /** Stable key extractor per row. */
  rowKey: (row: Row, index: number) => string;
  caption?: string;
  empty?: ReactNode;
}

/**
 * Semantic data table with a proper <caption> for screen readers. Wraps in an
 * overflow-x container so wide tables scroll instead of breaking page layout.
 */
export function Table<Row>({ columns, rows, rowKey, caption, empty }: TableProps<Row>) {
  return (
    <div style={{ overflowX: "auto", width: "100%" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--ov-text-sm)" }}>
        {caption && <caption className="ov-visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                style={{
                  textAlign: col.align ?? "left",
                  width: col.width,
                  padding: "var(--ov-space-2) var(--ov-space-3)",
                  borderBottom: "1px solid var(--ov-border)",
                  color: "var(--ov-text-muted)",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} style={{ padding: "var(--ov-space-5)", textAlign: "center", color: "var(--ov-text-muted)" }}>
                {empty ?? "No rows."}
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr key={rowKey(row, i)}>
                {columns.map((col) => (
                  <td
                    key={col.key}
                    style={{
                      textAlign: col.align ?? "left",
                      padding: "var(--ov-space-2) var(--ov-space-3)",
                      borderBottom: "1px solid var(--ov-neutral-100)",
                    }}
                  >
                    {col.cell(row, i)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
