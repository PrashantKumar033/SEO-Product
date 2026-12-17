import { Children, cloneElement, isValidElement, type ReactNode } from 'react';
export function ReadableTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return <div className="data-table readable-table"><table><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{Children.map(children, row => {
    if (!isValidElement<{ children?: ReactNode }>(row)) return row;
    return cloneElement(row, {}, Children.map(row.props.children, (cell, index) => {
      if (!isValidElement<{ children?: ReactNode; 'data-label'?: string }>(cell)) return cell;
      return cloneElement(cell, { 'data-label': headers[index] }, <div className="cell-value">{cell.props.children}</div>);
    }));
  })}</tbody></table></div>;
}
